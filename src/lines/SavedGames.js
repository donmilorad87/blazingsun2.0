import { formatDuration } from './OrbsGame.js';
import { SaveStore } from './SaveStore.js';

const NAME_MAX = 40;

export const SAVES_TEMPLATE = `
		<details class="orbs__saves" data-saves>
			<summary class="chat__button">Saved games</summary>
			<form class="orbs__save-form" data-save-form>
				<label>Name <input name="name" maxlength="${ NAME_MAX }" autocomplete="off" placeholder="My game"></label>
				<button class="chat__button chat__button--primary" type="submit">Save game</button>
			</form>
			<ol class="orbs__save-list" data-save-list aria-label="Saved games"></ol>
		</details>`;

/**
 * The "Saved games" panel of the Lines page: saves the running game under a name in IndexedDB, lists the saves and
 * loads or deletes them. `host` gives the running game (`current()`), takes a loaded one (`load( data )`) and
 * shows a message (`say( text )`).
 */
export class SavedGames {
	constructor( root, host, store = new SaveStore() ) {
		this.root = root;
		this.host = host;
		this.store = store;
		this.list = root.querySelector( '[data-save-list]' );
	}

	start() {
		const form = this.root.querySelector( '[data-save-form]' );
		if ( ! this.store.available ) {
			form.hidden = true;
			this.list.replaceChildren( this.item( 'Saving games is not available in this browser.' ) );
			return;
		}
		form.addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			this.save( form.elements.name ).catch( ( error ) => this.fail( 'save the game', error ) );
		} );
		this.list.addEventListener( 'click', ( event ) => this.onClick( event ) );
		this.refresh();
	}

	async save( input ) {
		const game = this.host.current();
		const name = input.value.trim().slice( 0, NAME_MAX ) || `Game of ${ new Date().toLocaleString() }`;
		await this.store.add( { name, savedAt: Date.now(), score: game.score, seconds: game.seconds, game: game.save() } );
		input.value = '';
		this.host.say( `Saved as "${ name }".` );
		await this.refresh();
	}

	onClick( event ) {
		const button = event.target.closest( 'button[data-id]' );
		if ( ! button ) {
			return;
		}
		const id = Number( button.dataset.id );
		const action = button.dataset.action === 'delete' ? this.remove( id ) : this.load( id );
		action.catch( ( error ) => this.fail( `${ button.dataset.action } the save`, error ) );
	}

	async load( id ) {
		const record = await this.store.get( id );
		if ( ! record || ! this.host.load( record.game ) ) {
			this.host.say( 'That save could not be read.' );
			return;
		}
		this.host.say( `Loaded "${ record.name }".` );
	}

	async remove( id ) {
		await this.store.remove( id );
		this.host.say( 'Save deleted.' );
		await this.refresh();
	}

	async refresh() {
		try {
			const saves = await this.store.list();
			this.list.replaceChildren( ...( saves.length ? saves.map( ( save ) => this.row( save ) ) : [ this.item( 'No saved games yet.' ) ] ) );
		} catch ( error ) {
			this.fail( 'list the saves', error );
		}
	}

	/** One save; its name is the player's text, so it only ever goes in as text. */
	row( save ) {
		const item = this.item( '' );
		const title = document.createElement( 'strong' );
		title.textContent = save.name;
		const details = document.createElement( 'span' );
		const seconds = Number.isInteger( save.seconds ) && save.seconds >= 0 ? save.seconds : 0;
		details.textContent = `Score ${ save.score } · ${ formatDuration( seconds ) } · ${ new Date( save.savedAt ).toLocaleString() }`;
		item.append( title, details, this.button( 'Load', 'load', save ), this.button( 'Delete', 'delete', save ) );
		return item;
	}

	button( label, action, save ) {
		const button = document.createElement( 'button' );
		button.type = 'button';
		button.className = 'chat__button';
		button.textContent = label;
		button.dataset.id = String( save.id );
		button.dataset.action = action;
		button.setAttribute( 'aria-label', `${ label } "${ save.name }"` );
		return button;
	}

	item( text ) {
		const item = document.createElement( 'li' );
		item.textContent = text;
		return item;
	}

	fail( what, error ) {
		console.error( `[Lines] could not ${ what }`, error );
		this.host.say( `Could not ${ what }.` );
	}
}
