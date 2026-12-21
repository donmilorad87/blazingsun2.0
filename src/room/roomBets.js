// The chips of one table of the hall of roulettes, as a seated player's terminal knows them (docs/roulette-room.md):
// the chips just clicked and not yet sent (BetBatch), and what the server has said lies on the table (TableBets):
// the player's own bets at the seat it sits at and credits from its answers, the other seats' chips (its own at other
// seats among them: a bet stays on the seat it was placed from) from the state and the live events.
// Nothing here is worked out about money: a stake and a balance are shown as the server gave them.
import { betOf, fieldKeyOf } from './roomBoard.js';

export const BATCH_MS = 250; // chips clicked within this time of each other go to the server together
export const MAX_BATCH = 100; // bets in one request, as the server takes them

/** The chips clicked since the last request: the same chip on the same field again is one bet of more chips. */
export class BetBatch {
	constructor() {
		this.bets = new Map(); // "field key|chip" => { field, chip, tokens }
	}

	get size() {
		return this.bets.size;
	}

	/** One more chip on a field. */
	add( field, chip ) {
		const id = `${ field.key }|${ chip }`;
		const bet = this.bets.get( id ) ?? { field, chip, tokens: 0 };
		bet.tokens++;
		this.bets.set( id, bet );
	}

	/** The bets to send now (at most MAX_BATCH; the rest stay for the next request), taken out of the batch. */
	take() {
		const taken = [];
		for ( const [ id, { field, chip, tokens } ] of this.bets ) {
			if ( taken.length >= MAX_BATCH ) {
				break;
			}
			taken.push( betOf( field, chip, tokens ) );
			this.bets.delete( id );
		}
		return taken;
	}

	clear() {
		this.bets.clear();
	}
}

const whole = ( value ) => ( Number.isInteger( value ) && value > 0 ? value : 0 );

export class TableBets {
	/**
	 * @param {string} table the table's key
	 * @param {?number} me the account's own id, and the seat it sits at: the chips of that seat come from the
	 * @param {?number} seat server's answers, not from the events (null: every seat's chips are the events')
	 */
	constructor( table, me, seat = null ) {
		this.table = table;
		this.me = me;
		this.seat = seat;
		this.roundNo = -1; // the round the chips belong to
		this.mine = []; // my bets of that round from my seat: { type, value, targets, tokens, chip, stake }
		this.others = new Map(); // "seat|account id" => { seat, bets: [{ type, value, targets, tokens, chip }] }
		this.credits = null; // as the server said last and the page may show; null: not told yet
		this.held = false; // the ball rolls: what the round paid is kept back until it lies
		this.kept = null; // the credits the server said meanwhile
		this.told = null; // what the round threw and paid me: { number, color, won }
	}

	/**
	 * The ball rolls (true, from its throw) or lies (false). The server settles a round at the throw, so from then
	 * on its answers carry the number, the winnings and the new credits: they are shown when the ball lies.
	 */
	hold( on ) {
		this.held = on;
		if ( ! on && this.kept !== null ) {
			this.credits = this.kept;
			this.kept = null;
		}
	}

	/** What the running round threw and paid me, once its ball lies; null before. */
	get payout() {
		return this.held ? null : this.told;
	}

	/** GET state: everything anew. */
	state( state ) {
		const table = Array.isArray( state?.tables ) ? state.tables.find( ( { key } ) => key === this.table ) : null;
		if ( ! table || ! Number.isInteger( table.round_no ) ) {
			return;
		}
		// A state that was asked before the round turned says nothing about the round the page is already in.
		if ( table.round_no >= this.roundNo ) {
			this.roundNo = table.round_no;
			this.others.clear();
			for ( const seat of Array.isArray( table.bets ) ? table.bets : [] ) {
				this.hear( seat );
			}
			this.mine = ( Array.isArray( state.me?.bets ) ? state.me.bets : [] ).filter( ( bet ) => bet?.table === this.table && bet.seat === this.seat );
		}
		this.#credits( state.me );
	}

	/** The answer of POST bets: all of my bets of the round, and my credits. */
	placed( answer ) {
		if ( ! answer || ! Number.isInteger( answer.round_no ) || answer.round_no < this.roundNo ) {
			return;
		}
		this.round( answer.round_no );
		this.mine = Array.isArray( answer.bets ) ? answer.bets : [];
		this.#credits( answer );
	}

	/** The answer of POST bets/clear. */
	cleared( answer ) {
		if ( ! answer || answer.round_no !== this.roundNo ) {
			return;
		}
		this.mine = [];
		this.#credits( answer );
	}

	/** The answer of GET result: the round's number and what it paid me at this seat, which is in the credits already. */
	paid( answer ) {
		this.#credits( answer );
		if ( ! answer || answer.round_no !== this.roundNo ) {
			return; // an earlier round's, come late: its credits are news all the same
		}
		const won = Array.isArray( answer.seats ) ? whole( answer.seats.find( ( paid ) => paid?.seat === this.seat )?.won ) : whole( answer.won );
		this.told = { number: String( answer.number ), color: answer.color, won };
		if ( this.held && this.credits === null && Number.isFinite( answer.credits ) ) {
			// A page loaded while the ball rolls: the credits as they were before the round paid, until it lies.
			this.credits = answer.credits - won;
		}
	}

	/** An event of the hall: another seat's chips ('bets': more of them; 'clear': all of that seat's taken back). */
	hear( event ) {
		if ( ! event || event.table !== this.table || ! Number.isInteger( event.id ) || ( event.id === this.me && event.seat === this.seat ) || ! Number.isInteger( event.round_no ) || event.round_no < this.roundNo ) {
			return;
		}
		this.round( event.round_no );
		const id = `${ event.seat }|${ event.id }`;
		if ( event.e === 'clear' ) {
			this.others.delete( id );
		} else if ( event.e === 'bets' && Array.isArray( event.bets ) ) {
			const seat = this.others.get( id ) ?? { seat: event.seat, bets: [] };
			seat.bets.push( ...event.bets );
			this.others.set( id, seat );
		}
	}

	/** The round that runs now: the chips of an earlier one are gone from the table. */
	round( roundNo ) {
		if ( Number.isInteger( roundNo ) && roundNo > this.roundNo ) {
			this.roundNo = roundNo;
			this.mine = [];
			this.others.clear();
			this.told = null;
		}
	}

	/** What I have on the table in this round, as the server counted it bet by bet. */
	get stake() {
		return this.mine.reduce( ( sum, bet ) => sum + whole( bet.stake ), 0 );
	}

	/**
	 * What lies on each field: field key => { stake, chip, others, othersChip }: my stake there and the chip I put
	 * there last; how many chips the other seats have there and the chip of the last of them.
	 */
	fields() {
		const fields = new Map();
		const at = ( bet ) => {
			const key = fieldKeyOf( bet );
			if ( key === null ) {
				return null;
			}
			if ( ! fields.has( key ) ) {
				fields.set( key, { stake: 0, chip: 0, others: 0, othersChip: 0 } );
			}
			return fields.get( key );
		};
		for ( const bet of this.mine ) {
			const field = at( bet );
			if ( field ) {
				field.stake += whole( bet.stake );
				field.chip = whole( bet.chip ) || field.chip;
			}
		}
		for ( const { bets } of this.others.values() ) {
			for ( const bet of bets ) {
				const field = at( bet );
				if ( field ) {
					field.others += whole( bet.tokens );
					field.othersChip = whole( bet.chip ) || field.othersChip;
				}
			}
		}
		return fields;
	}

	#credits( answer ) {
		if ( ! Number.isFinite( answer?.credits ) ) {
			return;
		}
		if ( this.held ) {
			this.kept = answer.credits;
		} else {
			this.credits = answer.credits;
		}
	}
}
