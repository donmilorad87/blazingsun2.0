// The game room's played tables in the hall: the domino tables (#87) and the chess tables (#88). While one is in that
// room their games are asked for every two seconds (GET /api/dominoes/tables and /api/chess/tables: no hands) and
// drawn on the tables (roomGameTables.js, RoomRenderer.setGames); a running chess clock is drawn anew every second.
// Sitting down on a player's chair opens that game over the hall (src/dominoes or src/chess, loaded then): the first
// at a free table sets its password (and the set, or the clock), the second gives that password. Standing up (E,
// Stand up, the game's Leave) closes it; the game itself waits on the server for a while, as on its own page.
import { ChessApi } from '../chess/ChessApi.js';
import { roomIndexAt } from './roomData.js';
import { add } from './roomGeometry.js';
import { chessMesh, dominoesMesh } from './roomGameTables.js';

const TICK_MS = 1000; // a running clock is drawn anew this often; the tables are asked every second tick
const GAMES = {
	dominoes: { name: 'Domino table', load: () => import( '../dominoes/hall.js' ).then( ( { DominoesApp } ) => DominoesApp ), tables: ( api ) => api.dominoesTables(), data: 'dominoes' },
	chess: { name: 'Chess table', load: () => import( '../chess/hall.js' ).then( ( { ChessApp } ) => ChessApp ), tables: ( api ) => api.chessTables(), data: 'chess' },
};

export class RoomTables {
	/** @param {RoomApp} app the hall, with its player (RoomPlayer) */
	constructor( app ) {
		this.app = app;
		const find = ( name ) => app.root.querySelector( `[data-room-${ name }]` );
		this.parts = { panel: find( 'play' ), title: find( 'play-title' ), game: find( 'play-game' ), close: find( 'play-close' ) };
		if ( Object.values( this.parts ).includes( null ) ) {
			throw new Error( 'the hall\'s page is missing the panel of the game tables' );
		}
		this.api = new ChessApi(); // the account's API with the chess calls: the dominoes' are the account's own
		this.gamesRoom = app.renderer.gamesRoom;
		this.shown = { dominoes: '', chess: '' }; // the last answers as text, to draw only what changed
		this.chess = []; // the chess tables as last told, and when (performance.now()), for their clocks
		this.chessAt = 0;
		this.dominoes = null; // the domino tables' mesh, kept while only a clock changes
		this.mesh = null;
		this.ticks = 0;
		this.asking = false;
		this.game = null; // the open game (DominoesApp or ChessApp)
		this.opened = 0; // counts the openings: a game loaded after its chair was left is not shown
		this.listeners = new AbortController();
		const { signal } = this.listeners;
		app.root.addEventListener( 'roulette-room:chair', ( { detail } ) => detail.player && this.#open( detail ), { signal } );
		app.root.addEventListener( 'roulette-room:unchair', () => this.#close(), { signal } );
		this.parts.close.addEventListener( 'click', () => app.player.stand(), { signal } );
		for ( const leave of [ 'dominoes:leave', 'chess:leave' ] ) {
			this.parts.game.addEventListener( leave, () => app.player.stand(), { signal } );
		}
		this.timer = setInterval( () => this.#tick(), TICK_MS );
	}

	/** The renderer was made anew (a lost graphics context): the games go on its tables again. */
	restore() {
		if ( this.mesh ) {
			this.app.renderer.setGames( this.mesh );
		}
	}

	destroy() {
		clearInterval( this.timer );
		this.listeners.abort();
		this.#close();
	}

	#tick() {
		const { me } = this.app.player;
		if ( document.hidden || roomIndexAt( me.x, me.z ) !== this.gamesRoom ) {
			return;
		}
		this.ticks++;
		if ( this.ticks % 2 === 0 ) {
			this.#ask();
		} else if ( this.chess.some( ( table ) => table?.clock?.running ) ) {
			this.#draw();
		}
	}

	/** Asks for both games' tables; draws them when either changed. */
	async #ask() {
		if ( this.asking ) {
			return;
		}
		this.asking = true;
		try {
			const [ dominoes, chess ] = await Promise.all( [ this.api.dominoesTables(), this.api.chessTables() ] );
			const texts = { dominoes: JSON.stringify( dominoes.tables ), chess: JSON.stringify( chess.tables ) };
			if ( texts.dominoes !== this.shown.dominoes ) {
				this.dominoes = dominoesMesh( dominoes.tables );
			}
			this.chess = Array.isArray( chess.tables ) ? chess.tables : [];
			this.chessAt = performance.now();
			if ( texts.dominoes !== this.shown.dominoes || texts.chess !== this.shown.chess ) {
				this.shown = texts;
				this.#draw();
			}
		} catch ( error ) {
			console.warn( '[Roulette room] the game tables could not be asked for:', error ); // asked again in two seconds
		} finally {
			this.asking = false;
		}
	}

	/** Both games on their tables, the chess clocks as they stand now. */
	#draw() {
		const mesh = chessMesh( this.chess, performance.now() - this.chessAt );
		if ( this.dominoes ) {
			add( mesh, this.dominoes );
		}
		this.mesh = mesh;
		this.app.renderer.setGames( mesh );
	}

	async #open( chair ) {
		const opening = ++this.opened;
		const { panel, title, game } = this.parts;
		const kind = GAMES[ chair.game ];
		title.textContent = `${ kind.name } ${ chair.table + 1 }`;
		panel.hidden = false;
		try {
			// Whether somebody set the table's password is asked now, not taken from the last look.
			const [ App, { tables } ] = await Promise.all( [ kind.load(), kind.tables( this.api ) ] );
			if ( opening !== this.opened ) {
				return; // stood up meanwhile
			}
			const root = Object.assign( document.createElement( 'div' ), { className: 'chat roulette-room__play-game' } );
			root.dataset[ kind.data ] = '';
			game.replaceChildren( root );
			this.game = new App( root, this.api, { table: chair.table, taken: Array.isArray( tables ) && Boolean( tables[ chair.table ] ) } );
			await this.game.start();
		} catch ( error ) {
			console.error( '[Roulette room] the game could not be opened:', error );
			game.textContent = 'The game could not be opened. Stand up and sit down again to try once more.';
		}
	}

	#close() {
		this.opened++;
		this.game?.stop();
		this.game = null;
		this.parts.game.replaceChildren();
		this.parts.panel.hidden = true;
	}
}
