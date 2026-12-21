// The game room's domino tables in the hall (#87): while one is in that room the tables' games are asked for every
// two seconds (GET /api/dominoes/tables: no hands) and drawn on the tables (roomGameTables.js, RoomRenderer.setGames).
// Sitting down on a player's chair opens the dominoes game over the hall (src/dominoes, loaded then): the first at a
// free table sets its password and set, the second gives that password. Standing up (E, Stand up, the game's Leave)
// closes it; the game itself waits on the server for a while, as on /games/dominoes/.
import { AccountApi } from '../account/AccountApi.js';
import { roomIndexAt } from './roomData.js';
import { dominoesMesh } from './roomGameTables.js';

const ASK_MS = 2000;

export class RoomTables {
	/** @param {RoomApp} app the hall, with its player (RoomPlayer) */
	constructor( app ) {
		this.app = app;
		const find = ( name ) => app.root.querySelector( `[data-room-${ name }]` );
		this.parts = { panel: find( 'play' ), title: find( 'play-title' ), game: find( 'play-game' ), close: find( 'play-close' ) };
		if ( Object.values( this.parts ).includes( null ) ) {
			throw new Error( 'the hall\'s page is missing the panel of the game tables' );
		}
		this.api = new AccountApi();
		this.gamesRoom = app.renderer.gamesRoom;
		this.tables = []; // the last answer: by table, null for a free one
		this.shown = ''; // and as text, to draw only what changed
		this.mesh = null;
		this.asking = false;
		this.game = null; // the open DominoesApp
		this.opened = 0; // counts the openings: a game loaded after its chair was left is not shown
		this.listeners = new AbortController();
		const { signal } = this.listeners;
		app.root.addEventListener( 'roulette-room:chair', ( { detail } ) => detail.player && this.#open( detail ), { signal } );
		app.root.addEventListener( 'roulette-room:unchair', () => this.#close(), { signal } );
		this.parts.close.addEventListener( 'click', () => app.player.stand(), { signal } );
		this.parts.game.addEventListener( 'dominoes:leave', () => app.player.stand(), { signal } );
		this.timer = setInterval( () => this.#ask(), ASK_MS );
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

	/** Asks for the tables while one is in the game room and the page is seen. */
	async #ask() {
		const { me } = this.app.player;
		if ( this.asking || document.hidden || roomIndexAt( me.x, me.z ) !== this.gamesRoom ) {
			return;
		}
		this.asking = true;
		try {
			const { tables } = await this.api.dominoesTables();
			const text = JSON.stringify( tables );
			if ( text !== this.shown ) {
				this.shown = text;
				this.tables = Array.isArray( tables ) ? tables : [];
				this.mesh = dominoesMesh( this.tables );
				this.app.renderer.setGames( this.mesh );
			}
		} catch ( error ) {
			console.warn( '[Roulette room] the domino tables could not be asked for:', error ); // asked again in two seconds
		} finally {
			this.asking = false;
		}
	}

	async #open( chair ) {
		const opening = ++this.opened;
		const { panel, title, game } = this.parts;
		title.textContent = `Domino table ${ chair.table + 1 }`;
		panel.hidden = false;
		try {
			// Whether somebody set the table's password is asked now, not taken from the last look.
			const [ { DominoesApp }, { tables } ] = await Promise.all( [ import( '../dominoes/hall.js' ), this.api.dominoesTables() ] );
			if ( opening !== this.opened ) {
				return; // stood up meanwhile
			}
			const root = Object.assign( document.createElement( 'div' ), { className: 'chat roulette-room__play-game' } );
			root.dataset.dominoes = '';
			game.replaceChildren( root );
			this.game = new DominoesApp( root, this.api, { table: chair.table, taken: Array.isArray( tables ) && Boolean( tables[ chair.table ] ) } );
			await this.game.start();
		} catch ( error ) {
			console.error( '[Roulette room] the dominoes game could not be opened:', error );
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
