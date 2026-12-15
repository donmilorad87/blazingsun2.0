import { Page } from '../js/Page.js';
import { ChatCrypto } from './ChatCrypto.js';
import { MessageVault } from './MessageVault.js';
import { PeerMesh } from './PeerMesh.js';
import { RoomFeed } from './RoomFeed.js';
import { Signaling } from './Signaling.js';

const MAX_TEXT_LEN = 2000;
// Small video: in a mesh everyone uploads their picture once per other person.
const VIDEO_QUALITY = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } };

// What each kind of room does with the messages. The chat goes through the PHP server (asked once a second), the
// video chat directly from browser to browser (WebRTC).
const ABOUT = {
	chat: {
		saved: 'Messages are not stored in a database. While a room is open, its latest messages wait on the server for the people in it, and they are gone when the room closes. In this browser they are saved encrypted with your personal password. The first password you enter becomes your password. It cannot be recovered: if you forget it, erase all messages and start again.',
		room: 'Share the room name (and the room password, if you set one) with the people you want to talk to. Messages go through the server of this site; with a room password they are encrypted in your browser first, so the server cannot read them.',
	},
	video: {
		saved: 'Messages are never stored in a database or on any server. They are saved only in this browser, encrypted with your personal password. The first password you enter becomes your password. It cannot be recovered: if you forget it, erase all messages and start again.',
		room: 'Share the room name (and the room password, if you set one) with the people you want to talk to. You connect directly to each other; messages never pass through this site.',
	},
};

// Static markup only: every user-supplied value is added later with textContent.
const TEMPLATE = `
	<p class="chat__status" role="status" aria-live="polite" data-status></p>
	<section class="chat__panel" data-view="unlock" aria-labelledby="chat-unlock-title">
		<h2 id="chat-unlock-title">Your messages</h2>
		<p data-about="saved"></p>
		<p>If you want nothing saved at all, not even in this browser, tick the box below. Then you need no personal
		password, and messages disappear when you leave the room.</p>
		<form class="chat__form" data-form="unlock">
			<label class="chat__check"><input type="checkbox" name="nosave"> Do not save any messages</label>
			<label data-password-field>Personal password <input type="password" name="password" required autocomplete="current-password"></label>
			<button class="chat__button chat__button--primary" type="submit">Continue</button>
		</form>
	</section>
	<section class="chat__panel" data-view="lobby" aria-labelledby="chat-lobby-title" hidden>
		<h2 id="chat-lobby-title">Create or join a room</h2>
		<p data-about="room"></p>
		<form class="chat__form" data-form="enter">
			<label>Your name <input name="nick" required maxlength="24" autocomplete="nickname"></label>
			<label>Room name <input name="room" required maxlength="40" list="chat-room-names" autocomplete="off"></label>
			<datalist id="chat-room-names"></datalist>
			<label>Room password (optional) <input type="password" name="password" autocomplete="off"></label>
			<div class="chat__actions">
				<button class="chat__button chat__button--primary" type="submit" name="create" value="1">Create room</button>
				<button class="chat__button" type="submit" name="create" value="">Join room</button>
			</div>
		</form>
	</section>
	<section class="chat__panel chat__panel--room" data-view="room" aria-labelledby="chat-room-title" hidden>
		<header class="chat__room-header">
			<h2 id="chat-room-title" data-room-title></h2>
			<button class="chat__button" type="button" data-leave>Leave room</button>
		</header>
		<section class="chat__people" aria-labelledby="chat-people-title">
			<h3 id="chat-people-title">People in this room (<span data-people-count>1</span>)</h3>
			<ul class="chat__peers" data-peers></ul>
		</section>
		<div class="chat__media" data-media hidden>
			<div class="chat__videos" data-videos></div>
			<div class="chat__form chat__form--devices" data-devices hidden>
				<label>Camera <select data-device="video"></select></label>
				<label>Microphone <select data-device="audio"></select></label>
			</div>
			<div class="chat__actions">
				<button class="chat__button" type="button" aria-pressed="false" data-mute="audio">Mute microphone</button>
				<button class="chat__button" type="button" aria-pressed="false" data-mute="video">Turn camera off</button>
				<button class="chat__button" type="button" aria-pressed="false" data-share hidden>Share screen</button>
			</div>
		</div>
		<ol class="chat__messages" role="log" aria-label="Messages" tabindex="0" data-messages></ol>
		<form class="chat__form chat__form--send" data-form="send">
			<label>Message <input name="text" required maxlength="${ MAX_TEXT_LEN }" autocomplete="off"></label>
			<button class="chat__button chat__button--primary" type="submit">Send</button>
		</form>
	</section>
	<button class="chat__button chat__button--danger" type="button" data-erase>Erase all messages</button>
`;

/** The chat page (kind "chat") and the video chat page (kind "video"): unlock → lobby → room. */
export class ChatApp {
	constructor( root, signaling = new Signaling( root.dataset.kind ) ) {
		this.root = root;
		this.kind = root.dataset.kind;
		this.signaling = signaling;
		this.vault = null;
		this.session = null; // { room, nick, mesh, stream } while in a room
	}

	start() {
		// After the page's own title and intro.
		this.root.insertAdjacentHTML( 'beforeend', TEMPLATE );
		this.root.querySelectorAll( '[data-about]' ).forEach( ( text ) => ( text.textContent = ABOUT[ this.kind ][ text.dataset.about ] ) );
		this.#form( 'unlock', ( form ) => this.#unlock( form ) );
		this.root.querySelector( '[name="nosave"]' ).addEventListener( 'change', () => this.#syncUnlockForm() );
		this.#form( 'enter', ( form, submitter ) => this.#enter( form.room.value.trim(), form.nick.value.trim(), form.password.value, submitter?.value === '1' ) );
		this.#form( 'send', ( form ) => this.#send( form ) );
		this.#find( 'leave' ).addEventListener( 'click', () => this.#leave() );
		this.#find( 'erase' ).addEventListener( 'click', () => this.#guard( () => this.#erase() ) );
		this.root.querySelectorAll( '[data-mute]' ).forEach( ( button ) => button.addEventListener( 'click', () => this.#toggleTrack( button ) ) );
		this.#find( 'share' ).addEventListener( 'click', () => this.#guard( () => this.#toggleShare() ) );
		this.root.querySelectorAll( '[data-device]' ).forEach( ( select ) => select.addEventListener( 'change', () => this.#guard( () => this.#switchDevice( select ) ) ) );
		// A camera or headset was plugged in or removed.
		navigator.mediaDevices?.addEventListener( 'devicechange', () => this.#guard( () => this.#listDevices() ) );
		// Tell the others right away when the page closes (otherwise they wait for the timeout).
		// Leaving for another page without a reload: end the calls and the camera, and tell the others.
		document.addEventListener( Page.LEAVING, () => this.#closeRoom( true ), { once: true } );
		window.addEventListener( 'pagehide', () => this.session && this.signaling.leave( this.session.room ).catch( () => {} ) );
	}

	#find( name ) {
		return this.root.querySelector( `[data-${ name }]` );
	}

	#form( name, handler ) {
		const form = this.root.querySelector( `[data-form="${ name }"]` );
		form.addEventListener( 'submit', ( event ) => {
			event.preventDefault();
			this.#guard( () => handler( form, event.submitter ), form );
		} );
	}

	/** Runs one user action: disables the form meanwhile and shows any error as the status line. */
	async #guard( action, form = null ) {
		const buttons = form ? [ ...form.querySelectorAll( 'button' ) ] : [];
		buttons.forEach( ( button ) => ( button.disabled = true ) );
		this.#status( '' );
		try {
			await action();
		} catch ( error ) {
			console.error( '[ChatApp]', error );
			this.#status( error.message || 'Something went wrong' );
		} finally {
			buttons.forEach( ( button ) => ( button.disabled = false ) );
		}
	}

	#status( text ) {
		this.#find( 'status' ).textContent = text;
	}

	#show( view ) {
		this.root.querySelectorAll( '[data-view]' ).forEach( ( section ) => ( section.hidden = section.dataset.view !== view ) );
		this.root.querySelector( `[data-view="${ view }"] input:not([type="hidden"])` )?.focus();
	}

	/** With "Do not save any messages" ticked there is no vault (and no personal password): nothing is written to this browser. */
	async #unlock( form ) {
		this.vault = form.nosave.checked ? null : await MessageVault.unlock( form.password.value );
		// The checkbox keeps its state: it is the mode until the page is reloaded.
		form.password.value = '';
		await this.#showLobby();
	}

	/** The personal password and the erase button only make sense when messages are saved. */
	#syncUnlockForm() {
		const form = this.root.querySelector( '[data-form="unlock"]' );
		this.#find( 'password-field' ).hidden = form.nosave.checked;
		form.password.disabled = form.nosave.checked;
		this.#find( 'erase' ).hidden = form.nosave.checked;
	}

	async #showLobby() {
		const names = await this.signaling.rooms().catch( ( error ) => {
			console.warn( '[ChatApp] could not load the room names', error );
			return [];
		} );
		this.root.querySelector( '#chat-room-names' ).replaceChildren( ...names.map( ( name ) => Object.assign( document.createElement( 'option' ), { value: name } ) ) );
		this.#show( 'lobby' );
	}

	async #enter( room, nick, password, create ) {
		const { key, verifier } = await ChatCrypto.roomKeys( this.kind, room, password );
		const media = this.kind === 'video';
		const stream = media ? await this.#camera() : null;
		let selfId;
		try {
			selfId = await this.signaling.enter( room, nick, verifier, create );
		} catch ( error ) {
			stream?.getTracks().forEach( ( track ) => track.stop() );
			throw error;
		}
		// The room's connection: `mesh` for both kinds (the same events and methods).
		const mesh = media ? new PeerMesh( { signaling: this.signaling, room, selfId, key, media, stream } ) : new RoomFeed( { signaling: this.signaling, room, key } );
		this.session = { room, nick, mesh, stream };
		mesh.addEventListener( 'peer', ( event ) => this.#onPeer( event.detail ) );
		mesh.addEventListener( 'message', ( event ) => this.#onMessage( event.detail ) );
		mesh.addEventListener( 'closed', () => {
			this.#closeRoom();
			this.#showLobby().then( () => this.#status( 'You were disconnected from the room.' ) );
		} );

		this.#find( 'room-title' ).textContent = room;
		// The user list starts with this browser's own user; the others are added as they connect (#onPeer).
		this.#find( 'peers' ).replaceChildren( Object.assign( document.createElement( 'li' ), { className: 'chat__peer chat__peer--self', textContent: `${ nick } (you)` } ) );
		this.#countPeople();
		this.#find( 'videos' ).replaceChildren();
		this.#find( 'media' ).hidden = ! media;
		this.root.querySelectorAll( '[data-mute]' ).forEach( ( button ) => button.setAttribute( 'aria-pressed', 'false' ) );
		// Sharing swaps the camera's track, so it needs a camera track to swap (and a desktop browser).
		this.#find( 'share' ).hidden = ! ( stream?.getVideoTracks().length && navigator.mediaDevices.getDisplayMedia );
		this.#find( 'share' ).setAttribute( 'aria-pressed', 'false' );
		this.#find( 'messages' ).replaceChildren();
		const history = this.vault ? ( await this.vault.all() ).filter( ( message ) => message.kind === this.kind && message.room === room ) : [];
		history.forEach( ( message ) => this.#render( message ) );
		if ( ! this.vault ) {
			this.#notice( 'Messages are not being saved. They disappear when you leave the room.' );
		}
		if ( media ) {
			this.#video( 'self', `${ nick } (you)`, stream );
			await this.#listDevices();
		}
		this.root.querySelector( '[data-form="enter"]' ).password.value = '';
		this.#show( 'room' );
		mesh.start();
	}

	/** Camera and microphone, or null (with an explanation) when they are unavailable or refused. */
	async #camera() {
		try {
			return await navigator.mediaDevices.getUserMedia( { audio: true, video: VIDEO_QUALITY } );
		} catch ( error ) {
			console.warn( '[ChatApp] no camera or microphone', error );
			this.#status( 'Camera and microphone are not available, so the others cannot see or hear you. You can still watch and write.' );
			return null;
		}
	}

	/** Fills the camera and microphone lists (device names are only known once access was granted). */
	async #listDevices() {
		const stream = this.session?.stream;
		this.#find( 'devices' ).hidden = ! stream;
		if ( ! stream ) {
			return;
		}
		const devices = await navigator.mediaDevices.enumerateDevices();
		this.root.querySelectorAll( '[data-device]' ).forEach( ( select ) => {
			const kind = select.dataset.device;
			const options = devices
				.filter( ( device ) => device.kind === `${ kind }input` )
				.map( ( device, index ) => new Option( device.label || `${ kind === 'video' ? 'Camera' : 'Microphone' } ${ index + 1 }`, device.deviceId ) );
			select.replaceChildren( ...options );
			select.value = stream.getTracks().find( ( track ) => track.kind === kind )?.getSettings().deviceId ?? '';
		} );
	}

	/** Switches to the chosen camera or microphone; the others keep seeing and hearing without reconnecting. */
	async #switchDevice( select ) {
		const { stream, mesh } = this.session;
		const kind = select.dataset.device;
		const old = stream.getTracks().find( ( track ) => track.kind === kind );
		const wanted = { deviceId: { exact: select.value }, ...( kind === 'video' && VIDEO_QUALITY ) };
		const open = async () => ( await navigator.mediaDevices.getUserMedia( { [ kind ]: wanted } ) ).getTracks()[ 0 ];
		let fresh;
		try {
			fresh = await open();
		} catch ( error ) {
			// Phones cannot open two cameras at once: release the current one and try again.
			console.warn( '[ChatApp] device busy, releasing the current one first', error );
			old?.stop();
			fresh = await open();
		}
		fresh.enabled = old?.enabled ?? true; // stay muted / camera off
		await mesh.replaceTrack( old, fresh );
		if ( old ) {
			old.stop();
			stream.removeTrack( old );
		}
		stream.addTrack( fresh );
	}

	async #leave() {
		await this.#closeRoom( true );
		await this.#showLobby();
	}

	/** Ends the connections and the camera; `tellServer` also takes this browser out of the room right away. */
	async #closeRoom( tellServer = false ) {
		if ( ! this.session ) {
			return;
		}
		const { room, mesh, stream, screen } = this.session;
		this.session = null;
		mesh.stop();
		stream?.getTracks().forEach( ( track ) => track.stop() );
		screen?.stop();
		this.#find( 'videos' ).replaceChildren();
		if ( tellServer ) {
			await this.signaling.leave( room ).catch( ( error ) => console.warn( '[ChatApp] leave failed', error ) );
		}
	}

	async #erase() {
		if ( ! window.confirm( 'Erase every saved message in this browser? This cannot be undone.' ) ) {
			return;
		}
		await this.#closeRoom( true );
		this.vault?.close();
		this.vault = null;
		await MessageVault.erase();
		this.#show( 'unlock' );
		this.#status( 'All messages erased. Choose a new personal password.' );
	}

	async #send( form ) {
		const text = form.text.value.trim();
		if ( text === '' || ! this.session ) {
			return;
		}
		await this.session.mesh.send( text ); // the chat: refused by the server, the text stays in the field
		form.reset();
		form.text.focus();
		await this.#keep( { nick: this.session.nick, text, mine: true } );
	}

	#onMessage( { nick, text } ) {
		// Peers are other people's browsers: accept only a plain text of sane length.
		if ( typeof text !== 'string' || text === '' || text.length > MAX_TEXT_LEN ) {
			return;
		}
		this.#keep( { nick, text, mine: false } ).catch( ( error ) => console.error( '[ChatApp] could not save a message', error ) );
	}

	/** Shows a message and, unless the user chose to save nothing, saves it encrypted in this browser. */
	async #keep( { nick, text, mine } ) {
		const message = { kind: this.kind, room: this.session.room, nick, text, mine, at: Date.now() };
		this.#render( message );
		await this.vault?.add( message );
	}

	#render( { nick, text, mine, at } ) {
		const item = document.createElement( 'li' );
		item.className = mine ? 'chat__message chat__message--mine' : 'chat__message';
		const author = Object.assign( document.createElement( 'span' ), { className: 'chat__author', textContent: nick } );
		const time = Object.assign( document.createElement( 'time' ), { dateTime: new Date( at ).toISOString(), textContent: new Date( at ).toLocaleTimeString( [], { hour: '2-digit', minute: '2-digit' } ) } );
		const body = Object.assign( document.createElement( 'p' ), { textContent: text } );
		item.append( author, ' ', time, body );
		this.#log( item );
	}

	#notice( text ) {
		this.#log( Object.assign( document.createElement( 'li' ), { className: 'chat__notice', textContent: text } ) );
	}

	#log( item ) {
		const list = this.#find( 'messages' );
		list.append( item );
		list.scrollTop = list.scrollHeight;
	}

	#onPeer( { id, nick, state, stream } ) {
		const list = this.#find( 'peers' );
		const item = list.querySelector( `[data-peer="${ id }"]` ) ?? list.appendChild( Object.assign( document.createElement( 'li' ), { className: 'chat__peer' } ) );
		item.dataset.peer = id;
		const previous = item.dataset.state;
		item.dataset.state = state;
		const labels = { connecting: 'connecting…', connected: 'connected', failed: 'could not connect', left: 'left' };
		item.textContent = `${ nick } (${ labels[ state ] })`;
		if ( state !== previous ) {
			if ( state === 'connected' ) {
				this.#notice( `${ nick } joined.` );
			} else if ( state === 'failed' ) {
				this.#notice( `Could not connect to ${ nick }. Their network or yours blocks direct connections.` );
			} else if ( state === 'left' ) {
				this.#notice( `${ nick } left.` );
				item.remove();
			}
		}
		this.#countPeople();
		if ( this.kind === 'video' ) {
			this.#video( id, nick, state === 'connected' || state === 'connecting' ? stream : null );
		}
	}

	/** People actually in the conversation: this user plus everyone connected. */
	#countPeople() {
		this.#find( 'people-count' ).textContent = String( 1 + this.#find( 'peers' ).querySelectorAll( '[data-state="connected"]' ).length );
	}

	/** Adds, updates or (stream null) removes one video tile. */
	#video( id, label, stream ) {
		const videos = this.#find( 'videos' );
		let tile = videos.querySelector( `[data-tile="${ id }"]` );
		if ( ! stream ) {
			tile?.remove();
			return;
		}
		if ( ! tile ) {
			tile = Object.assign( document.createElement( 'figure' ), { className: 'chat__tile' } );
			tile.dataset.tile = id;
			// Never play this browser's own microphone back.
			const video = Object.assign( document.createElement( 'video' ), { autoplay: true, playsInline: true, muted: id === 'self' } );
			tile.append( video, Object.assign( document.createElement( 'figcaption' ), { textContent: label } ) );
			videos.append( tile );
		}
		const video = tile.querySelector( 'video' );
		if ( video.srcObject !== stream ) {
			video.srcObject = stream;
		}
	}

	/** Sends the screen instead of the camera, or the camera again; the others keep the same connection. */
	async #toggleShare() {
		const session = this.session;
		if ( session?.screen ) {
			await this.#stopShare();
			return;
		}
		const screen = ( await navigator.mediaDevices.getDisplayMedia( { video: true } ) ).getVideoTracks()[ 0 ];
		if ( this.session !== session ) {
			screen.stop(); // left the room while the browser's picker was open
			return;
		}
		session.screen = screen;
		session.mesh.screen = screen; // for people who join while sharing
		// The browser's own "Stop sharing" bar ends the track.
		screen.addEventListener( 'ended', () => this.#guard( () => this.#stopShare() ) );
		await session.mesh.replaceTrack( session.stream.getVideoTracks()[ 0 ], screen );
		this.#video( 'self', `${ session.nick } (you)`, new MediaStream( [ screen ] ) );
		this.#find( 'share' ).setAttribute( 'aria-pressed', 'true' );
	}

	async #stopShare() {
		const session = this.session;
		const screen = session?.screen;
		if ( ! screen ) {
			return;
		}
		session.screen = null;
		session.mesh.screen = null;
		// The current camera track: it may have been switched to another camera while sharing.
		await session.mesh.replaceTrack( screen, session.stream.getVideoTracks()[ 0 ] );
		screen.stop();
		this.#video( 'self', `${ session.nick } (you)`, session.stream );
		this.#find( 'share' ).setAttribute( 'aria-pressed', 'false' );
	}

	#toggleTrack( button ) {
		const off = button.getAttribute( 'aria-pressed' ) !== 'true';
		button.setAttribute( 'aria-pressed', String( off ) );
		this.session?.stream?.getTracks()
			.filter( ( track ) => track.kind === button.dataset.mute )
			.forEach( ( track ) => ( track.enabled = ! off ) );
	}
}
