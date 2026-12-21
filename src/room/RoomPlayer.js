// The player in the hall of roulettes: one's own figure (walked with the keys or the on-screen stick, running with
// Shift or the stick pushed fully, crouching with Ctrl held or C, jumping with Space; followed by the camera), everybody else as the hall's live events tell of them, the names over their heads, and sitting down on a
// stool and standing up again. RoomApp makes it for a logged-in account and calls step() and names() every frame.
//
// For what is built on a seat (the betting terminal), the page's [data-roulette-room] hears
//   'roulette-room:seated'  detail: { table, seat }  (the table's key as the API names it, the seat 0–7)
//   'roulette-room:stood'
// and carries data-seated="<table key>" meanwhile; `link` (RoomLink) passes on the state and every event of the hall.
// On a chair of the game room's tables (roomGameTables.js, no seat of the server's: the others see the 'sit' pose) it hears
//   'roulette-room:chair'  detail: the chair of GAME_CHAIRS  (a player's chair: RoomTables opens that table's game)
//   'roulette-room:unchair'
// and carries data-seated="<game>-<table>" meanwhile, like a stool's.
import { ENTRIES, ROOMS, SEATS, TABLES, WALLS, roomIndexAt } from './roomData.js';
import { FIGURES, FIGURE_MESHES, poseFigure } from './roomFigure.js';
import { CRAWL_FLOOR, FLOOR } from './roomFurniture.js';
import { boardView, nearestChair } from './roomGameTables.js';
import { MoveThrottle, RoomLink } from './RoomLink.js';
import { RoomMesh } from './RoomMesh.js';
import { RoomPeople } from './RoomPeople.js';
import { FOLLOW, JUMP, POSES, WALKER, followZoom, nearestSeat, seatView, stepGait, stride, walk, walkerView, wrapAngle } from './roomWalk.js';

const FIGURE_KEY = 'roulette-room-figure'; // localStorage: the figure chosen last
const WHEEL_LINE_PX = 40; // a wheel that counts in lines: about this many pixels a line
const VIEW_KEY = 'roulette-room-view'; // sessionStorage: first (person) or over (the shoulder), once V chose it
const ENTRANCE = { x: 0, z: 13, spread: 3 }; // where one comes in: somewhere along the wall, not all on one spot
const FRONT = 2.95; // a view's button puts one this far in front of its table's axis: within reach of a stool
const BEHIND_STOOL = 0.75; // where one stands up to: behind the stool, clear of it
const BEHIND_CHAIR = 0.6; // and behind a chair of the game room: past the table's edge
const NAME_HEIGHT = { walking: 1.95, seated: 1.72, crouched: 0.4, crawling: 1.15, lowered: 0.28 }; // crouched, crawling, on a chair (lower than a stool): this much lower
const STICK_RUN = 0.95; // the touch stick pushed this far out runs
const TIDY_MS = 1000; // how often the silent are let go and the list of people is written anew
const NO_SEAT = -1;
const clamp = ( value, low, high ) => Math.min( high, Math.max( low, value ) );
const tableOf = ( seat ) => TABLES.find( ( { key } ) => key === seat.table );
const chairName = ( chair ) => `${ chair.game === 'chess' ? 'chess' : 'domino' } table ${ chair.table + 1 }`;
const STEP = new Float32Array( 2 );
const PLACE = new Float64Array( 2 );
const BEHIND = new Float64Array( 2 ); // where the camera behind the figure is let stand
const CAMERA_RADIUS = 0.25; // kept from the walls, so that the picture never shows behind one

/** The view V chose in this visit: true first person, false over the shoulder, null not chosen. */
function rememberedView() {
	try {
		const view = sessionStorage.getItem( VIEW_KEY );
		return view === 'first' || view === 'over' ? view === 'first' : null;
	} catch ( error ) {
		console.warn( '[Roulette room] the chosen view could not be read:', error );
		return null;
	}
}

/** The figure chosen last time, or the first one. */
function rememberedFigure() {
	try {
		const figure = localStorage.getItem( FIGURE_KEY );
		return FIGURES.includes( figure ) ? figure : FIGURES[ 0 ];
	} catch ( error ) {
		console.warn( '[Roulette room] the chosen figure could not be read:', error );
		return FIGURES[ 0 ];
	}
}

export class RoomPlayer {
	/**
	 * @param {RoomApp} app the hall (its root, canvas, camera, renderer and status line)
	 * @param {number} id the account's id, as the hall's events carry it
	 */
	constructor( app, id ) {
		this.app = app;
		const find = ( name ) => app.root.querySelector( `[data-room-${ name }]` );
		this.parts = { figure: find( 'figure' ), message: find( 'message' ), sit: find( 'sit' ), stand: find( 'stand' ), stick: find( 'stick' ), knob: find( 'knob' ), names: find( 'names' ), people: find( 'people' ), jump: find( 'jump' ), crouch: find( 'crouch' ), crawl: find( 'crawl' ) };
		if ( Object.values( this.parts ).includes( null ) ) {
			throw new Error( 'the hall\'s page is missing a part of the player\'s controls' );
		}
		this.me = { x: ENTRANCE.x + ( Math.random() * 2 - 1 ) * ENTRANCE.spread, z: ENTRANCE.z, dir: 0, phase: 0, pace: 0, seat: null, chair: null, figure: rememberedFigure(), pose: POSES[ 0 ], crouch: 0, crawl: 0, run: 0, air: -1, ground: JUMP.rest, lift: 0, speed: 1, queued: 0 };
		this.held = { run: false, crouch: false, alt: false, jump: false }; // Shift, Ctrl, Alt (with Ctrl: crawls) and Space
		this.crouched = false; // C and the crouch button: until pressed again
		this.crawling = false; // the crawl button: until pressed again
		this.wants = { run: false, crouch: false, crawl: false, jump: false, moving: false }; // what the gait is asked, every frame
		// V: from one's own eyes or over one's shoulder. Until V is pressed, seated from the eyes and walking from behind.
		this.chosenView = rememberedView();
		this.behind = FOLLOW.behind; // how far behind the walker its camera is (the wheel), when not at the eyes
		this.magnify = 1; // and how much the view from the eyes is magnified (the wheel, to watch a board up close)
		this.people = new RoomPeople( id );
		this.link = new RoomLink();
		// The moves peer to peer; the hub carries them too where a channel is missing. ?relay: only through the TURN server.
		this.mesh = new RoomMesh( id, { relay: new URLSearchParams( window.location.search ).has( 'relay' ) } );
		this.throttle = new MoveThrottle();
		this.relaying = true; // whether my moves (not only the heartbeat) go through the hub
		this.echo = { atMs: NaN, x: NaN, z: NaN, ms: NaN }; // my last move told to the hub, and how long it took to come back
		this.stick = { forward: 0, right: 0 };
		this.view = { position: [ 0, FOLLOW.height, 0 ], yaw: 0, pitch: FOLLOW.pitch }; // the camera's place, written anew every frame
		this.labels = new Map(); // id => the name over that person's head
		this.count = 0; // how many people are written into the renderer's vertices
		this.busy = false; // a sit or stand is being asked
		this.seatChangedMs = -Infinity; // when the server last took my sit or stand
		this.sending = false; // a move is being told
		this.offered = NO_SEAT; // the stool the prompt is about
		this.holder = 0; // and who sits on it
		this.offeredChair = null; // or the chair of the game room
		this.chairKey = ''; // and which chair, and who sits on it, the prompt said last
		this.tidiedMs = 0;
		this.listed = -1; // the people's version the list shows
		app.camera.place( { position: [ this.me.x, FOLLOW.height, this.me.z + FOLLOW.behind ], yaw: 0, pitch: FOLLOW.pitch } );
		this.#listen();
		this.link.open();
		this.mesh.start();
		// A tab in the background draws no frames: the heartbeat that keeps the place and the seat goes on from here.
		this.heartbeat = setInterval( () => document.hidden && this.#report( performance.now() ), TIDY_MS );
	}

	/**
	 * A key of the hall that is the player's own: E sits down or stands up (Escape opens the menu: RoomMenu), Shift held runs, Ctrl held crouches,
	 * Ctrl and Alt held crawl, C crouches or stands up again, Space jumps (held: one jump after another), V looks from one's own eyes or over one's shoulder.
	 *
	 * @return {boolean} whether it was one
	 */
	key( event, down ) {
		const { code } = event;
		if ( code === 'ShiftLeft' || code === 'ShiftRight' ) {
			this.held.run = down;
		} else if ( code === 'ControlLeft' || code === 'ControlRight' ) {
			this.held.crouch = down;
			this.held.alt = event.altKey;
		} else if ( code === 'AltLeft' || code === 'AltRight' ) {
			this.held.alt = down;
		} else if ( code === 'KeyC' || code === 'Space' || code === 'KeyV' ) {
			this.held.jump = code === 'Space' ? down : this.held.jump; // held, it bunny hops
			if ( down && ! event.repeat && code === 'KeyC' ) {
				this.#crouch( ! this.crouched );
			} else if ( down && ! event.repeat ) {
				( code === 'Space' ? this.jump() : this.#turnView() );
			}
		} else if ( code === 'KeyE' ) {
			if ( down && ! event.repeat ) {
				( this.me.seat || this.me.chair ? this.stand() : this.sit() );
			}
		} else {
			return false;
		}
		return true;
	}

	/** Jumps with the next frame, if the figure stands on the floor (not seated, not already in the air). */
	jump() {
		this.wants.jump = ! this.me.seat;
	}

	/**
	 * A view's button: the figure is put in front of that table (or back at the entrance), looking at it.
	 *
	 * @return {boolean} whether it went (not from a seat)
	 */
	goTo( name ) {
		const { me, app } = this;
		if ( me.seat || me.chair ) {
			this.#say( 'Stand up first to walk somewhere else.' );
			return false;
		}
		const table = TABLES.find( ( { key } ) => key === name );
		const entry = ENTRIES[ name ] ?? ENTRIES.roulette; // a room's button: where one comes into it
		me.x = table ? table.x : entry.x;
		me.z = table ? table.z + FRONT : entry.z;
		app.camera.yaw = table ? 0 : entry.yaw;
		app.camera.pitch = FOLLOW.pitch;
		return true;
	}

	/** Sits down on the stool within reach, if it is free (or on the game room's chair within reach). */
	async sit() {
		const { me } = this;
		const index = nearestSeat( me.x, me.z );
		if ( index < 0 && ! this.busy && ! me.seat && ! me.chair ) {
			this.#takeChair( nearestChair( me.x, me.z ) );
			return;
		}
		if ( this.busy || me.seat || me.chair || index < 0 || this.people.takenBy( index ) ) {
			return;
		}
		this.busy = true;
		// Asked now: the hall's own 'sit' event can hide the button (and take the focus off it) before the answer comes.
		const fromButton = document.activeElement === this.parts.sit;
		try {
			await this.link.sit( SEATS[ index ].table, SEATS[ index ].seat, me.figure );
			this.seatChangedMs = performance.now();
			this.#seated( SEATS[ index ], fromButton );
		} catch ( error ) {
			console.warn( '[Roulette room] the seat was refused:', error );
			this.#say( error.message ); // the server's own words: "This seat is taken."
		} finally {
			this.busy = false;
		}
	}

	/** Stands up from the seat (or the chair). */
	async stand() {
		if ( this.me.chair ) {
			this.#leaveChair( document.activeElement === this.parts.stand );
			return;
		}
		if ( this.busy || ! this.me.seat ) {
			return;
		}
		this.busy = true;
		const fromButton = document.activeElement === this.parts.stand;
		try {
			await this.link.stand();
			this.seatChangedMs = performance.now();
			this.#stood( '', fromButton );
		} catch ( error ) {
			console.warn( '[Roulette room] standing up was refused:', error );
			this.#say( error.message );
		} finally {
			this.busy = false;
		}
	}

	/**
	 * One frame: walks, brings the others along, tells the server, and writes everybody into the renderer's vertices
	 * (`count` of them).
	 *
	 * @param {number} seconds since the last frame
	 * @param {{forward: number, right: number, turn: number}} keys what is pressed
	 */
	step( seconds, keys ) {
		const now = performance.now();
		if ( ! this.me.seat && ! this.me.chair ) {
			this.#walk( seconds, keys );
			this.#offer();
		}
		this.people.step( seconds );
		if ( now - this.tidiedMs >= TIDY_MS ) {
			this.tidiedMs = now;
			this.#tidy( now );
		}
		this.#report( now );
		this.#draw();
	}

	/**
	 * Puts every name over its head, for the picture the camera's matrix draws.
	 *
	 * @param {Float32Array} matrix the camera's view and projection
	 * @param {number} width the canvas in CSS pixels
	 * @param {number} height
	 */
	names( matrix, width, height ) {
		const { list } = this.people;
		for ( let index = 0; index < list.length; index++ ) {
			const person = list[ index ];
			const seat = person.seat ?? person.chair;
			const x = seat ? seat.x : person.x;
			const y = seat ? NAME_HEIGHT.seated - ( person.seat ? 0 : NAME_HEIGHT.lowered ) : NAME_HEIGHT.walking + person.lift - person.crouch * NAME_HEIGHT.crouched - ( person.crawl || 0 ) * NAME_HEIGHT.crawling;
			const z = seat ? seat.z : person.z;
			const depth = matrix[ 3 ] * x + matrix[ 7 ] * y + matrix[ 11 ] * z + matrix[ 15 ];
			// Behind the camera or too far to read: no name.
			const shown = depth > 0.5 && depth < 30;
			const left = shown ? Math.round( ( ( matrix[ 0 ] * x + matrix[ 4 ] * y + matrix[ 8 ] * z + matrix[ 12 ] ) / depth + 1 ) / 2 * width ) : -1;
			const top = shown ? Math.round( ( 1 - ( matrix[ 1 ] * x + matrix[ 5 ] * y + matrix[ 9 ] * z + matrix[ 13 ] ) / depth ) / 2 * height ) : -1;
			if ( left !== person.left || top !== person.top ) {
				person.left = left;
				person.top = top;
				this.#label( person, shown, left, top );
			}
		}
	}

	/** Stops listening and asking (the page is left). */
	destroy() {
		clearInterval( this.heartbeat );
		this.link.close();
		this.mesh.stop();
		this.listeners.abort();
	}

	#label( person, shown, left, top ) {
		let label = this.labels.get( person.id );
		if ( ! label ) {
			label = Object.assign( document.createElement( 'span' ), { className: 'roulette-room__name' } );
			this.labels.set( person.id, label );
			this.parts.names.append( label );
		}
		if ( label.textContent !== person.nick ) {
			label.textContent = person.nick; // as text, never as markup: a name is whatever its owner typed
		}
		label.hidden = ! shown;
		label.style.transform = `translate(${ left }px, ${ top }px) translate(-50%, -100%)`;
	}

	#walk( seconds, keys ) {
		const { me, view, wants, stick } = this;
		const { camera } = this.app;
		if ( keys.turn !== 0 ) {
			camera.lookBy( keys.turn * WALKER.turn * seconds, 0 );
		}
		const forward = clamp( keys.forward + stick.forward, -1, 1 );
		const right = clamp( keys.right + stick.right, -1, 1 );
		wants.run = this.held.run || Math.hypot( stick.forward, stick.right ) >= STICK_RUN;
		// Ctrl with Alt crawls, Ctrl alone crouches; in a duct one can do nothing but crawl.
		const room = ROOMS[ roomIndexAt( me.x, me.z ) ];
		wants.crawl = ( this.held.crouch && this.held.alt ) || this.crawling || Boolean( room?.crawl );
		wants.crouch = ( this.held.crouch && ! this.held.alt ) || this.crouched;
		wants.jump ||= this.held.jump && ! me.seat;
		wants.moving = forward !== 0 || right !== 0;
		me.pose = stepGait( me, wants, seconds );
		wants.jump = false; // a jump is pressed once: not kept for later, not doubled in the air
		stride( STEP, forward, right, camera.yaw, WALKER.speed * me.speed * seconds );
		walk( PLACE, me.x, me.z, STEP[ 0 ], STEP[ 1 ], WALKER.radius, wants.crawl ? CRAWL_FLOOR : FLOOR ); // only a crawler passes a grille
		const walked = Math.hypot( PLACE[ 0 ] - me.x, PLACE[ 1 ] - me.z );
		me.x = PLACE[ 0 ];
		me.z = PLACE[ 1 ];
		me.dir = wrapAngle( camera.yaw );
		me.phase += walked * WALKER.cadence;
		me.pace += ( ( walked > 0 ? 1 : 0 ) - me.pace ) * Math.min( 1, seconds * 10 );
		// The camera stays behind the figure, looking where it looks.
		walkerView( view.position, me, camera.yaw, this.firstPerson(), FIGURE_MESHES[ me.figure ].eyes, this.behind );
		Object.assign( camera.zoom, { scale: this.firstPerson() ? this.magnify : 1, x: 0, y: 0 } ); // seated, the zoom is the betting table's (RoomGame)
		// Behind the figure, but never behind a wall: as far as one walks from the figure towards there.
		walk( BEHIND, me.x, me.z, view.position[ 0 ] - me.x, view.position[ 2 ] - me.z, CAMERA_RADIUS, WALLS );
		view.position[ 0 ] = BEHIND[ 0 ];
		view.position[ 2 ] = BEHIND[ 1 ];
		view.yaw = camera.yaw;
		view.pitch = camera.pitch;
		camera.place( view );
	}

	/** The prompt for the stool within reach: to sit down, or who has it. Written only when it changes. */
	#offer() {
		const index = nearestSeat( this.me.x, this.me.z );
		if ( index < 0 ) {
			this.#offerChair( nearestChair( this.me.x, this.me.z ) );
			if ( this.offeredChair ) {
				return;
			}
		} else {
			this.offeredChair = null;
			this.chairKey = '';
		}
		const holder = index < 0 ? 0 : ( this.people.takenBy( index )?.id ?? 0 );
		if ( index === this.offered && holder === this.holder ) {
			return;
		}
		this.offered = index;
		this.holder = holder;
		this.parts.sit.hidden = index < 0 || holder !== 0;
		if ( index < 0 ) {
			this.#say( '' );
		} else if ( holder !== 0 ) {
			this.#say( `This seat is taken by ${ this.people.takenBy( index ).nick || 'another player' }.` );
		} else {
			this.#say( `Press E to sit at ${ tableOf( SEATS[ index ] ).name }, seat ${ SEATS[ index ].seat + 1 }.` );
		}
	}

	/** The prompt for the game room's chair within reach: to play or to watch, or who sits there. */
	#offerChair( chair ) {
		const holder = chair ? this.people.onChair( chair ) : undefined;
		const key = chair ? `${ chair.table }/${ chair.chair }/${ holder?.id ?? 0 }` : '';
		if ( key === this.chairKey ) {
			return;
		}
		this.chairKey = key;
		this.offeredChair = chair;
		this.offered = NO_SEAT;
		this.parts.sit.hidden = ! chair || Boolean( holder );
		if ( ! chair ) {
			this.#say( '' );
		} else if ( holder ) {
			this.#say( `This chair is taken by ${ holder.nick || 'another player' }.` );
		} else {
			this.#say( chair.player ? `Press E to play at ${ chairName( chair ) }.` : `Press E to sit and watch ${ chairName( chair ) }.` );
		}
	}

	/** Sits down on a free chair of the game room: a player's opens the table's game (RoomTables), a watcher's looks at the board. */
	#takeChair( chair ) {
		const { me, app, parts } = this;
		if ( ! chair || this.people.onChair( chair ) ) {
			return;
		}
		const fromButton = document.activeElement === parts.sit;
		Object.assign( me, { chair, x: chair.x - chair.facing[ 0 ] * BEHIND_CHAIR, z: chair.z - chair.facing[ 1 ] * BEHIND_CHAIR } );
		this.chairKey = '';
		this.offeredChair = null;
		app.menu?.release();
		( app.calm ? app.camera.place( boardView( chair ) ) : app.camera.flyTo( boardView( chair ) ) );
		parts.sit.hidden = true;
		parts.stand.hidden = false;
		if ( fromButton ) {
			app.canvas.focus();
		}
		this.#say( chair.player ? `You sit at ${ chairName( chair ) }. Press E or Stand up to leave it.` : `You watch ${ chairName( chair ) }. Press E to stand up.` );
		this.throttle.reset();
		app.root.dataset.seated = `${ chair.game }-${ chair.table }`;
		app.root.dispatchEvent( new CustomEvent( 'roulette-room:chair', { detail: chair } ) );
	}

	/** Gets up from the chair: the figure stands behind it. */
	#leaveChair( fromButton = false ) {
		const { app, parts } = this;
		if ( ! this.me.chair ) {
			return;
		}
		this.me.chair = null;
		app.camera.pitch = FOLLOW.pitch;
		parts.stand.hidden = true;
		if ( fromButton ) {
			app.canvas.focus();
		}
		this.#say( '' );
		this.throttle.reset();
		delete app.root.dataset.seated;
		app.root.dispatchEvent( new CustomEvent( 'roulette-room:unchair' ) );
	}

	/** Whether the camera is at one's own eyes (then one's own head is not drawn). */
	firstPerson() {
		return this.chosenView ?? Boolean( this.me.seat || this.me.chair );
	}

	/** V: the other view, kept for the visit; seated, the camera goes there and the betting table is fitted into it. */
	#turnView() {
		this.magnify = 1;
		this.#setView( ! this.firstPerson() );
	}

	/** The wheel while walking: the camera nearer or further behind, into the eyes, magnified there, and out again. */
	#wheel( event ) {
		if ( this.me.seat ) {
			return; // seated, the wheel zooms the betting table (RoomGame)
		}
		event.preventDefault();
		const first = this.firstPerson();
		const view = followZoom( { behind: this.behind, first, magnify: this.magnify }, event.deltaY * ( event.deltaMode === 1 ? WHEEL_LINE_PX : 1 ) );
		this.behind = view.behind;
		this.magnify = view.magnify;
		if ( view.first !== first ) {
			this.#setView( view.first );
		}
	}

	/** The view from the eyes (first) or from behind, kept for the visit. */
	#setView( first ) {
		const { app, me } = this;
		this.chosenView = first;
		app.root.dataset.view = this.chosenView ? 'first' : 'over';
		try {
			sessionStorage.setItem( VIEW_KEY, app.root.dataset.view );
		} catch ( error ) {
			console.warn( '[Roulette room] the chosen view could not be remembered:', error );
		}
		if ( me.seat ) {
			this.#seatCamera( me.seat );
			app.root.dispatchEvent( new CustomEvent( 'roulette-room:view' ) );
		}
	}

	/** The camera goes to the seat's view: the eyes, or over the shoulder. */
	#seatCamera( seat ) {
		const { app } = this;
		const view = seatView( seat, ! this.firstPerson(), app.canvas.clientWidth < app.canvas.clientHeight );
		if ( app.calm ) {
			app.camera.place( view );
		} else {
			app.camera.flyTo( view );
		}
	}

	/** Crouches until told otherwise (C, the crouch button), or stands up straight again. */
	#crouch( on ) {
		this.crouched = on;
		this.parts.crouch.setAttribute( 'aria-pressed', String( on ) );
		if ( on && this.crawling ) {
			this.#crawl( false );
		}
	}

	/** Crawls until told otherwise (the crawl button), or gets up again. */
	#crawl( on ) {
		this.crawling = on;
		this.parts.crawl.setAttribute( 'aria-pressed', String( on ) );
		if ( on && this.crouched ) {
			this.#crouch( false );
		}
	}

	#say( message ) {
		this.parts.message.textContent = message;
	}

	/** The seat is mine: the figure sits, the camera goes to its eyes, and whoever listens is told. */
	#seated( seat, fromButton = false ) {
		const { parts, app } = this;
		Object.assign( this.me, { seat, x: seat.x - seat.facing[ 0 ] * BEHIND_STOOL, z: seat.z - seat.facing[ 1 ] * BEHIND_STOOL } );
		this.offered = NO_SEAT;
		this.#seatCamera( seat );
		parts.sit.hidden = true;
		parts.stand.hidden = false;
		if ( fromButton ) {
			app.canvas.focus(); // the button was in the menu, which closed: the keyboard is in the hall again (E stands up)
		}
		this.#say( `You sit at ${ tableOf( seat ).name }, seat ${ seat.seat + 1 }. Press E to stand up.` );
		this.throttle.reset(); // the seat's first heartbeat goes at once
		app.root.dataset.seated = seat.table;
		app.root.dispatchEvent( new CustomEvent( 'roulette-room:seated', { detail: { table: seat.table, seat: seat.seat } } ) );
	}

	/** The seat is given up (asked for, or the server let it go): the figure stands behind its stool. */
	#stood( message, fromButton = false ) {
		const { parts, app } = this;
		if ( ! this.me.seat ) {
			return;
		}
		this.me.seat = null;
		app.camera.pitch = FOLLOW.pitch;
		parts.stand.hidden = true;
		if ( fromButton ) {
			app.canvas.focus();
		}
		this.#say( message );
		this.throttle.reset();
		delete app.root.dataset.seated;
		app.root.dispatchEvent( new CustomEvent( 'roulette-room:stood' ) );
	}

	/** Tells the server where the figure is: while it walks, and now and then when it is still (see MoveThrottle). */
	#report( now ) {
		const { me } = this;
		const seat = me.seat ?? me.chair;
		const x = seat ? seat.x : me.x;
		const z = seat ? seat.z : me.z;
		const dir = seat ? wrapAngle( seat.yaw ) : me.dir;
		const pose = me.chair ? 'sit' : ( me.seat ? POSES[ 0 ] : me.pose ); // a stool is the server's seat; a chair is told
		this.mesh.tell( now, x, z, dir, me.figure, pose );
		const relaying = this.mesh.needsRelay( this.people.list );
		if ( relaying && ! this.relaying ) {
			this.throttle.reset(); // somebody new hears of me through the hub: where I am now, at once
		}
		this.relaying = relaying;
		if ( this.sending || ! this.throttle.due( now, x, z, dir, relaying, pose ) ) {
			return;
		}
		this.throttle.sent( now, x, z, dir, pose );
		Object.assign( this.echo, { atMs: now, x: Math.round( x * 100 ), z: Math.round( z * 100 ) } );
		this.sending = true;
		this.link.move( x, z, dir, me.figure, pose ).then( ( { seated } ) => {
			if ( seated === false && ! this.busy ) {
				this.#stood( 'Your seat is free again: the hall did not hear from you for too long.' );
			}
		}, ( error ) => console.warn( '[Roulette room] a move was not taken:', error ) ).finally( () => {
			this.sending = false;
		} );
	}

	#draw() {
		const { me } = this;
		const { list } = this.people;
		let count = 0;
		// One's own figure is always there; seen from its eyes, without its head.
		this.#pose( me, count++, this.firstPerson() );
		for ( let index = 0; index < list.length; index++ ) {
			this.#pose( list[ index ], count++, false );
		}
		this.count = count;
	}

	/** Writes one person for the renderer: the figure, and where it stands (its shadow lies there). */
	#pose( person, slot, headless ) {
		const { crowd, feet } = this.app.renderer;
		const place = person.seat ?? person.chair ?? person;
		poseFigure( crowd, slot, FIGURE_MESHES[ person.figure ], person, headless );
		feet[ slot * 2 ] = place.x;
		feet[ slot * 2 + 1 ] = place.z;
	}

	/** Once a second: who was silent for too long goes, with their name, and the list of people is brought up to date. */
	#tidy( now ) {
		const { people, labels, parts } = this;
		people.prune( now );
		this.app.root.dataset.at = `${ this.me.x.toFixed( 2 ) },${ this.me.z.toFixed( 2 ) }`; // where one's own figure stands, as the list has the others
		if ( this.app.meter ) {
			this.mesh.measure(); // the channels' round trip, only for the frame meter
		}
		for ( const [ id, label ] of labels ) {
			if ( ! people.byId.has( id ) ) {
				label.remove();
				labels.delete( id );
			}
		}
		if ( people.version === this.listed ) {
			return;
		}
		this.listed = people.version;
		parts.people.replaceChildren( ...people.list.map( ( person ) => {
			const where = person.seat ? `sits at ${ tableOf( person.seat ).name }, seat ${ person.seat.seat + 1 }` : ( person.chair ? `sits at ${ chairName( person.chair ) }` : 'walks in the hall' );
			const item = Object.assign( document.createElement( 'li' ), { textContent: `${ person.nick }: ${ where }` } );
			item.dataset.person = person.id;
			item.dataset.at = `${ person.tx.toFixed( 2 ) },${ person.tz.toFixed( 2 ) }`;
			item.dataset.pose = person.pose;
			return item;
		} ) );
	}

	/** The state as the server has it: everybody's seats, and my own (taken in another window, or let go). */
	#state( state ) {
		this.people.seated( state.tables, performance.now() );
		const mine = state.me?.seat ? SEATS.find( ( { table, seat } ) => table === state.me.seat.table && seat === state.me.seat.seat ) : null;
		// A state asked before my last sit or stand was taken is older than it: it would undo it (and the focus with it).
		if ( this.busy || this.link.stateAskedMs < this.seatChangedMs || ( mine ?? null ) === this.me.seat ) {
			return;
		}
		if ( mine ) {
			this.#seated( mine );
		} else {
			this.#stood( 'Your seat is free again.' );
		}
	}

	/** An event of the hub. A `pos` of somebody whose moves come over a channel only says they are here, and under what name. */
	#heard( event, now ) {
		if ( event?.e !== 'pos' ) {
			this.people.hear( event, now );
			return;
		}
		const { echo, mesh } = this;
		if ( event.id === this.people.me ) {
			if ( Math.round( event.x * 100 ) === echo.x && Math.round( event.z * 100 ) === echo.z ) {
				echo.ms = now - echo.atMs; // my move, back from the hub: what it takes the others to see it that way
			}
			return;
		}
		const placed = ! mesh.connected( event.id );
		mesh.counts.hub += placed ? 1 : 0;
		this.people.hear( event, now, placed );
	}

	/** For the frame meter (?fps): how the moves travel, and how fast. */
	meshLine() {
		const echo = Number.isFinite( this.echo.ms ) ? `${ this.echo.ms.toFixed( 0 ) } ms` : '–';
		return `${ this.count } figures, mine seen ${ this.firstPerson() ? 'from its eyes' : 'over the shoulder' } · ${ this.mesh.summary() } · hub round trip ${ echo }`;
	}

	/** The live stream was refused: said in words (and tried again, but for a session that ended). */
	#offline( status ) {
		const { status: line } = this.app;
		if ( status === 401 ) {
			const login = Object.assign( document.createElement( 'a' ), { href: `/login/?next=${ window.location.pathname }`, textContent: 'Log in' } );
			line.replaceChildren( 'You are not logged in any more. ', login, ' to walk the hall and take a seat.' );
		} else if ( status === 409 ) {
			line.textContent = 'The hall is full, or this account already has it open in three tabs. You can look round; a place is asked for again every few seconds.'; // the server answers both alike
		} else {
			line.textContent = 'The hall\'s live connection is down: the other players are not shown for now. It is tried again every few seconds.';
		}
		line.hidden = false;
	}

	#listen() {
		const { parts, link, me } = this;
		this.listeners = new AbortController();
		const { signal } = this.listeners;
		link.addEventListener( 'state', ( { detail } ) => this.#state( detail ), { signal } );
		link.addEventListener( 'event', ( { detail } ) => this.#heard( detail, performance.now() ), { signal } );
		this.mesh.addEventListener( 'pos', ( { detail } ) => this.people.hear( detail, performance.now() ), { signal } );
		link.addEventListener( 'offline', ( { detail } ) => this.#offline( detail.status ), { signal } );
		link.addEventListener( 'live', () => {
			this.app.status.hidden = true;
		}, { signal } );
		parts.sit.addEventListener( 'click', () => this.sit(), { signal } );
		parts.stand.addEventListener( 'click', () => this.stand(), { signal } );
		// The figure: the one chosen last time is marked; another is worn at once and remembered.
		for ( const choice of parts.figure.querySelectorAll( 'input' ) ) {
			choice.checked = choice.value === me.figure;
		}
		parts.figure.addEventListener( 'change', ( { target } ) => {
			if ( ! FIGURES.includes( target.value ) ) {
				return;
			}
			me.figure = target.value;
			this.throttle.reset();
			try {
				localStorage.setItem( FIGURE_KEY, me.figure );
			} catch ( error ) {
				console.warn( '[Roulette room] the chosen figure could not be remembered:', error );
			}
		}, { signal } );
		parts.jump.addEventListener( 'click', () => this.jump(), { signal } );
		this.app.canvas.addEventListener( 'wheel', ( event ) => this.#wheel( event ), { signal, passive: false } );
		parts.crouch.addEventListener( 'click', () => this.#crouch( ! this.crouched ), { signal } );
		parts.crawl.addEventListener( 'click', () => this.#crawl( ! this.crawling ), { signal } );
		// A key let go while the hall is not in focus is never heard as let go.
		this.app.canvas.addEventListener( 'blur', () => Object.assign( this.held, { run: false, crouch: false, alt: false, jump: false } ), { signal } );
		this.#listenToStick( signal );
	}

	/** The on-screen stick of touch screens: pushed from its middle, it walks that way. */
	#listenToStick( signal ) {
		const { stick, knob } = this.parts;
		let held = null;
		const push = ( event ) => {
			if ( event.pointerId !== held ) {
				return;
			}
			const box = stick.getBoundingClientRect();
			const reach = box.width / 2;
			const right = clamp( ( event.clientX - box.left - reach ) / reach, -1, 1 );
			const forward = clamp( ( box.top + reach - event.clientY ) / reach, -1, 1 );
			Object.assign( this.stick, { forward, right } );
			knob.style.transform = `translate(${ Math.round( right * reach * 0.6 ) }px, ${ Math.round( -forward * reach * 0.6 ) }px)`;
		};
		const release = () => {
			held = null;
			Object.assign( this.stick, { forward: 0, right: 0 } );
			knob.style.transform = '';
		};
		stick.addEventListener( 'pointerdown', ( event ) => {
			held = event.pointerId;
			stick.setPointerCapture( held );
			push( event );
		}, { signal } );
		stick.addEventListener( 'pointermove', push, { signal } );
		stick.addEventListener( 'pointerup', release, { signal } );
		stick.addEventListener( 'pointercancel', release, { signal } );
	}
}
