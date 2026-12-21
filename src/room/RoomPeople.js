// The other people of the hall of roulettes, as the hall's live events tell of them (docs/roulette-room.md): where
// each one walks and what they do (running, crouched, jumping: 'pos'), who sits where ('sit', 'stand', and the seats of GET state). Between two 'pos' a figure is
// eased towards where it was last heard of; whoever is silent for too long has left.
import { SEATS, SEATS_PER_TABLE, TABLES, seatOf } from './roomData.js';
import { FIGURES } from './roomFigure.js';
import { chairAt } from './roomGameTables.js';
import { JUMP, POSES, WALKER, stepGait } from './roomWalk.js';

export const MAX_PEOPLE = 40; // as many as the hall lets in
export const SILENCE_MS = 15_000; // three missed heartbeats: gone
export const SEATED_SILENCE_MS = 30_000; // as long as the server keeps a seat
const EASE = 8; // this part of the way to where a figure was heard of, every second
const LEAP = 6; // metres: further than this it is not walked, the figure is simply there
const NICK_LENGTH = 40;
const WANTS = { run: false, crouch: false, crawl: false, jump: false, moving: true }; // what a person's pose asks of the gait: reused every frame

/** The place of a seat in SEATS, or -1. */
function seatIndex( tableKey, seat ) {
	const found = seatOf( tableKey, seat );
	return found ? TABLES.findIndex( ( { key } ) => key === tableKey ) * SEATS_PER_TABLE + seat : -1;
}

export class RoomPeople {
	/** @param {number} me the account's own id: its own events are no other person */
	constructor( me ) {
		this.me = me;
		this.list = []; // everybody but me, for the drawing: no order
		this.byId = new Map();
		this.seats = new Map(); // place in SEATS => { id, nick } of who sits there (me too)
		this.version = 0; // counts up with everything that changes who is here, where they were heard of or who sits
	}

	/**
	 * One event of the hall's stream. Other kinds (bets, clear, result) are not about people and are let pass.
	 *
	 * @param {Object} event as docs/roulette-room.md lists them
	 * @param {number} nowMs the clock every call here is given (any one clock)
	 * @param {boolean} placed false: a `pos` tells only that the person is here, their name and figure (their place
	 *   comes faster over a peer-to-peer channel, RoomMesh)
	 */
	hear( event, nowMs, placed = true ) {
		if ( ! event || ! Number.isInteger( event.id ) ) {
			return;
		}
		if ( event.e === 'pos' && Number.isFinite( event.x + event.z + event.dir ) ) {
			const person = this.#person( event, nowMs );
			if ( person ) {
				person.heardMs = nowMs;
				if ( placed ) {
					const pose = POSES.includes( event.pose ) ? event.pose : POSES[ 0 ];
					// A jump is told by every move while it lasts: it is played once, from where it begins.
					person.hop ||= pose === 'jump' && person.pose !== 'jump';
					Object.assign( person, { tx: event.x, tz: event.z, tdir: event.dir, pose } );
					// 'sit' away from the stools: on a chair of the game room's tables, if one is right there.
					person.chair = pose === 'sit' ? chairAt( event.x, event.z ) : null;
				}
				this.version++;
			}
		} else if ( event.e === 'sit' ) {
			this.#sit( seatIndex( event.table, event.seat ), event, nowMs );
			this.version++;
		} else if ( event.e === 'stand' ) {
			this.#free( event.id );
			this.version++;
		}
	}

	/** The seats as GET state lists them (`tables`): who is not listed any more has no seat. */
	seated( tables, nowMs ) {
		this.seats.clear();
		this.list.forEach( ( person ) => {
			person.seat = null;
		} );
		for ( const table of Array.isArray( tables ) ? tables : [] ) {
			for ( const taken of Array.isArray( table.seats ) ? table.seats : [] ) {
				if ( Number.isInteger( taken.id ) ) {
					this.#sit( seatIndex( table.key, taken.seat ), { id: taken.id, nick: taken.username, figure: taken.figure }, nowMs );
				}
			}
		}
		this.version++;
	}

	/** Who sits on a seat (its place in SEATS): { id, nick }, or undefined. */
	takenBy( index ) {
		return this.seats.get( index );
	}

	/** Who sits on a chair of the game room (one of GAME_CHAIRS), or undefined. */
	onChair( chair ) {
		return this.list.find( ( person ) => person.chair === chair );
	}

	/** Lets go of everybody who was not heard of for too long; a seat goes with its owner. */
	prune( nowMs ) {
		for ( let index = this.list.length - 1; index >= 0; index-- ) {
			const person = this.list[ index ];
			if ( nowMs - person.heardMs > ( person.seat ? SEATED_SILENCE_MS : SILENCE_MS ) ) {
				this.#free( person.id );
				this.list.splice( index, 1 );
				this.byId.delete( person.id );
				this.version++;
			}
		}
	}

	/** Brings every figure nearer to where it was heard of, and its legs along. Called every frame: allocates nothing. */
	step( seconds ) {
		if ( ! ( seconds > 0 ) ) {
			return;
		}
		const part = 1 - Math.exp( -EASE * seconds );
		for ( let index = 0; index < this.list.length; index++ ) {
			const person = this.list[ index ];
			const dx = person.tx - person.x;
			const dz = person.tz - person.z;
			const apart = Math.hypot( dx, dz );
			const near = apart > LEAP ? 1 : part;
			person.x += dx * near;
			person.z += dz * near;
			person.dir += Math.atan2( Math.sin( person.tdir - person.dir ), Math.cos( person.tdir - person.dir ) ) * part; // the short way round
			const walked = apart > LEAP ? 0 : apart * near;
			person.phase += walked * WALKER.cadence;
			person.pace += ( Math.min( 1, walked / seconds / WALKER.speed * 2 ) - person.pace ) * part;
			WANTS.run = person.pose === 'run';
			WANTS.crouch = person.pose === 'crouch';
			WANTS.crawl = person.pose === 'crawl';
			WANTS.jump = person.hop;
			stepGait( person, WANTS, seconds );
			person.hop &&= person.air < 0;
		}
	}

	/** The person an event is about, new if need be (while there is room); nobody for my own events. */
	#person( { id, nick, figure, x, z, dir }, nowMs ) {
		if ( id === this.me ) {
			return null;
		}
		let person = this.byId.get( id );
		if ( ! person ) {
			if ( this.list.length >= MAX_PEOPLE ) {
				return null;
			}
			// Somebody new stands where they are first heard of.
			const at = [ x, z, dir ].map( ( value ) => Number.isFinite( value ) ? value : 0 );
			person = { id, nick: '', figure: FIGURES[ 0 ], x: at[ 0 ], z: at[ 1 ], dir: at[ 2 ], tx: at[ 0 ], tz: at[ 1 ], tdir: at[ 2 ], phase: 0, pace: 0, seat: null, chair: null, heardMs: nowMs, pose: POSES[ 0 ], hop: false, crouch: 0, crawl: 0, run: 0, air: -1, ground: JUMP.rest, lift: 0, speed: 1, queued: 0 };
			this.byId.set( id, person );
			this.list.push( person );
		}
		if ( typeof nick === 'string' && nick !== '' ) {
			person.nick = nick.slice( 0, NICK_LENGTH );
		}
		if ( FIGURES.includes( figure ) ) {
			person.figure = figure;
		}
		return person;
	}

	#sit( index, event, nowMs ) {
		if ( index < 0 ) {
			return;
		}
		this.#free( event.id ); // an account has one seat
		// Never seen walking, they are taken to be at their seat (where they also get up again).
		const person = this.#person( { ...event, x: SEATS[ index ].x, z: SEATS[ index ].z, dir: SEATS[ index ].yaw }, nowMs );
		this.seats.set( index, { id: event.id, nick: typeof event.nick === 'string' ? event.nick.slice( 0, NICK_LENGTH ) : '' } );
		if ( person ) {
			person.seat = SEATS[ index ];
		}
	}

	#free( id ) {
		for ( const [ index, holder ] of this.seats ) {
			if ( holder.id === id ) {
				this.seats.delete( index );
			}
		}
		const person = this.byId.get( id );
		if ( person ) {
			person.seat = null;
		}
	}
}
