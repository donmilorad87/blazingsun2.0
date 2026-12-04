// The record player of the snow page. Its master switch gives it power (without it nothing turns or plays), a slider
// sets the volume, and its knob turns the record; the arm is then put on the record by hand (or with
// the slider, from the keyboard), and where the needle lands is where the song plays from: the record's edge is the
// start of the song, its label the end. Moving the arm moves through the song; lifting it off stops the music.
// The record itself can be taken by hand and moved back and forth: it scratches, and turning it winds the song
// forwards or backwards, one turn of the record at a time.
import { snowParam, snowParamBool, snowParamColour } from './params.js';

const TRACK = '/audio/snow.mp3';
// The player's colours: the panel's setting gramophone<Name>, the CSS variable the drawing and the styles read it
// from, and the colour it has when nothing is set (the same as in page.html.twig, snow.scss and SnowScene.js).
const COLOURS = {
	WoodColor1: [ '--snow-g-wood-1', '#c58a4c' ],
	WoodColor2: [ '--snow-g-wood-2', '#a5682f' ],
	WoodColor3: [ '--snow-g-wood-3', '#7c4a20' ],
	WoodEdgeColor: [ '--snow-g-wood-edge', '#55300f' ],
	WoodLinesColor: [ '--snow-g-wood-lines', '#6b3d17' ],
	RecordColor: [ '--snow-g-record', '#111318' ],
	RecordLinesColor: [ '--snow-g-record-lines', '#2c2f38' ],
	RecordShineColor: [ '--snow-g-record-shine', '#ffffff' ],
	StickerColor1: [ '--snow-g-sticker-1', '#ff3ea5' ],
	StickerColor2: [ '--snow-g-sticker-2', '#ffb02e' ],
	StickerLinesColor: [ '--snow-g-sticker-lines', '#ffffff' ],
	ArmColor: [ '--snow-g-arm', '#c3c8d4' ],
	NeedleHeadColor: [ '--snow-g-head', '#ffb02e' ],
	PowerOnColor: [ '--snow-g-power-on', '#ff6a3d' ],
	PowerOffColor: [ '--snow-g-power-off', '#2a2d35' ],
	SpinKnobColor: [ '--snow-g-knob', '#2a2d35' ],
	SpinOnColor: [ '--snow-g-spin-on', '#1fc04a' ],
	SpinOffColor: [ '--snow-g-spin-off', '#e02020' ],
	VolumeBarColor: [ '--snow-g-volume-bar', '#ffb02e' ],
	VolumeSlotColor: [ '--snow-g-volume-slot', '#1c1208' ],
	VolumeHandleColor: [ '--snow-g-volume-handle', '#9aa0ad' ],
};
// The arm's angles in degrees, from hanging straight down (see the drawing in page.html.twig and snow.scss).
const ARM_REST = -10;
const ARM_START = 10.2; // the needle at the record's edge
const ARM_END = 36.3; // the needle at the label
const ARM_CATCH = 5; // let go at least this far in: the needle is on the record
// The arm's pivot in the drawing, which runs from -16 to 100 across and from 0 to 80 down.
const PIVOT_X = 66;
const PIVOT_Y = 16;
const DRAWING_LEFT = -16;
const DRAWING_WIDTH = 136;
const DRAWING_HEIGHT = 80;
// The record's middle in the drawing.
const RECORD_X = 36;
const RECORD_Y = 43;

// The equalizer's three bands: the kind of filter and where it works (Hz). A knob at 5 leaves the band as it is,
// 0 takes 12 dB away, 10 adds 12 dB.
const BANDS = { low: [ 'lowshelf', 250 ], mid: [ 'peaking', 1000 ], high: [ 'highshelf', 4000 ] };
const bandGain = ( knobValue ) => ( Math.min( 10, Math.max( 0, Number( knobValue ) || 0 ) ) - 5 ) * 2.4;

/**
 * The scratch: hiss through a filter, louder and brighter the faster the record is moved by hand. Made here from
 * noise, no sound file. Returns null where the browser has no Web Audio.
 */
function makeScratch() {
	if ( window.AudioContext === undefined ) {
		return null;
	}
	const context = new AudioContext();
	const noise = context.createBuffer( 1, context.sampleRate, context.sampleRate );
	const samples = noise.getChannelData( 0 );
	for ( let i = 0; i < samples.length; i++ ) {
		samples[ i ] = Math.random() * 2 - 1;
	}
	const source = context.createBufferSource();
	source.buffer = noise;
	source.loop = true;
	const filter = context.createBiquadFilter();
	filter.type = 'bandpass';
	filter.Q.value = 1.4;
	const gain = context.createGain();
	gain.gain.value = 0;
	source.connect( filter ).connect( gain ).connect( context.destination );
	source.start();
	return {
		/** @param {number} speed how fast the record moves under the needle, degrees per ms */
		move( speed ) {
			const now = context.currentTime;
			gain.gain.setTargetAtTime( Math.min( 0.6, speed * 0.6 ), now, 0.015 );
			filter.frequency.setTargetAtTime( 500 + Math.min( 1, speed ) * 3500, now, 0.015 );
			gain.gain.setTargetAtTime( 0, now + 0.06, 0.05 ); // silent again when the hand stops
		},
		close: () => context.close(),
	};
}

/**
 * @param {HTMLElement} player the record player (.snow__sound); it comes hidden and is shown here
 * @param {(isPlaying: boolean) => void} onPlaying told each time the music starts or stops
 * @param {number} footerHeight px the site's footer covers at the bottom of the window: the player starts above it
 * @return {() => void} stops the music and lets go of the page
 */
export function startSnowSound( player, onPlaying, footerHeight = 0 ) {
	const power = player.querySelector( '.snow__sound-power' );
	const master = player.querySelector( '.snow__sound-master' );
	const volume = player.querySelector( '.snow__sound-volume' );
	const arm = player.querySelector( '.snow__sound-arm' );
	const seek = player.querySelector( '.snow__sound-seek' );
	const audio = new Audio();
	audio.preload = 'none';
	audio.src = TRACK;
	// power: the master switch; knob: the record's own switch; needle: null (off the record) or 0 to 1.
	const state = { power: false, knob: false, needle: null, held: false, playing: false };
	const record = player.querySelector( '.snow__sound-record' );
	// The record held by hand: where the hand was last (degrees, ms), how far the record is turned, the noise maker.
	const hand = { held: false, angle: 0, time: 0, turned: 0, scratch: null };

	// The player's settings, from the control panel ("Gramophone"); the defaults are repeated there (SnowScene.js).
	// One turn of the record is this much of the song (1.8 s: 33 1/3 turns a minute); the song's length divided by
	// it is the number of turns from the record's edge to its label.
	const secondsPerTurn = () => Math.max( 0.2, snowParam( 'gramophoneSecondsPerTurn', 1.8 ) );
	const applySettings = () => {
		player.style.setProperty( '--snow-sound-off', `${ snowParam( 'gramophoneSizeOff', 220 ) }px` );
		player.style.setProperty( '--snow-sound-on', `${ snowParam( 'gramophoneSizeOn', 408 ) }px` );
		player.style.setProperty( '--snow-sound-turn', `${ secondsPerTurn() }s` );
		for ( const [ name, [ variable, colour ] ] of Object.entries( COLOURS ) ) {
			player.style.setProperty( variable, snowParamColour( `gramophone${ name }`, colour ) );
		}
	};
	// Anything changed or pressed in the panel: take the settings again, once the panel has stored them.
	const onPanel = ( event ) => {
		if ( event.target.closest?.( '#snow-control-panel' ) ) {
			setTimeout( applySettings, 0 );
		}
	};
	const showArm = ( degrees ) => player.style.setProperty( '--arm', degrees );
	const showNeedle = () => {
		showArm( state.needle === null ? ARM_REST : ARM_START + ( ARM_END - ARM_START ) * state.needle );
		seek.value = state.needle === null ? -1 : Math.round( state.needle * 100 );
	};
	// The music plays while the record turns with the needle on it.
	const update = () => {
		// Held by hand (scratching), the song waits, but the music is still on: the disco ball stays.
		// Without power nothing turns and nothing plays, whatever the knob and the needle say.
		const turning = state.power && state.knob;
		const musicOn = turning && state.needle !== null;
		const playing = musicOn && ! hand.held;
		player.classList.toggle( 'snow__sound--on', state.power );
		player.classList.toggle( 'snow__sound--turning', turning );
		power.setAttribute( 'aria-pressed', String( state.knob ) );
		master.setAttribute( 'aria-pressed', String( state.power ) );
		if ( playing ) {
			wireEqualizer();
			audio.play().catch( ( error ) => {
				if ( error.name !== 'AbortError' ) {
					console.warn( 'The snow page has no music:', error );
					player.hidden = true;
				}
			} );
		} else {
			audio.pause();
		}
		if ( musicOn !== state.playing ) {
			state.playing = musicOn;
			onPlaying( musicOn );
		}
	};
	// The song from where the needle is; its length is known once the file's first part has arrived.
	const playFromNeedle = () => {
		const jump = () => {
			if ( state.needle !== null && audio.duration > 0 ) {
				audio.currentTime = Math.min( state.needle * audio.duration, audio.duration - 0.25 );
			}
		};
		if ( audio.duration > 0 ) {
			jump();
		} else {
			audio.addEventListener( 'loadedmetadata', jump, { once: true } );
		}
		update();
	};
	const armAngle = ( event ) => {
		const box = player.getBoundingClientRect();
		const x = ( event.clientX - box.left ) / box.width * DRAWING_WIDTH + DRAWING_LEFT - PIVOT_X;
		const y = ( event.clientY - box.top ) / box.height * DRAWING_HEIGHT - PIVOT_Y;
		return Math.min( ARM_END, Math.max( ARM_REST, Math.atan2( y, x ) * 180 / Math.PI - 90 ) );
	};

	const onPower = () => {
		state.knob = ! state.knob;
		update();
	};
	const onMaster = () => {
		state.power = ! state.power;
		update();
	};
	// The equalizer: the song goes through three filters, built the first time it plays (the browser gives no
	// sound before the visitor has done something). Without Web Audio the knobs turn and the song plays as it is.
	const equalizer = { context: null, filters: {} };
	const knobs = [ ...player.querySelectorAll( '.snow__sound-knob input' ) ];
	const wireEqualizer = () => {
		if ( window.AudioContext === undefined ) {
			return;
		}
		if ( equalizer.context === null ) {
			equalizer.context = new AudioContext();
			let node = equalizer.context.createMediaElementSource( audio );
			for ( const knob of knobs ) {
				const [ type, frequency ] = BANDS[ knob.dataset.band ];
				const filter = equalizer.context.createBiquadFilter();
				filter.type = type;
				filter.frequency.value = frequency;
				filter.gain.value = bandGain( knob.value );
				equalizer.filters[ knob.dataset.band ] = filter;
				node = node.connect( filter );
			}
			node.connect( equalizer.context.destination );
		}
		equalizer.context.resume().catch( ( error ) => console.warn( 'The snow page\'s equalizer cannot start:', error ) );
	};
	const onKnob = ( event ) => {
		const knob = event.target;
		knob.parentElement.style.setProperty( '--turn', knob.value );
		const filter = equalizer.filters[ knob.dataset.band ];
		if ( filter !== undefined ) {
			filter.gain.value = bandGain( knob.value );
		}
	};
	const onVolume = () => {
		audio.volume = Number( volume.value ) / 100;
		volume.style.setProperty( '--volume', `${ volume.value }%` ); // the lit part of its slot
	};
	const onTake = ( event ) => {
		state.held = true;
		player.classList.add( 'snow__sound--held' );
		arm.setPointerCapture( event.pointerId );
	};
	const onMove = ( event ) => {
		if ( state.held ) {
			showArm( armAngle( event ) );
		}
	};
	const onLetGo = ( event ) => {
		if ( ! state.held ) {
			return;
		}
		state.held = false;
		player.classList.remove( 'snow__sound--held' );
		const angle = armAngle( event );
		state.needle = angle < ARM_CATCH ? null : Math.max( 0, ( angle - ARM_START ) / ( ARM_END - ARM_START ) );
		showNeedle();
		playFromNeedle();
	};
	const onSeek = () => {
		state.needle = Number( seek.value ) < 0 ? null : Number( seek.value ) / 100;
		showNeedle();
		playFromNeedle();
	};
	const handAngle = ( event ) => {
		const box = player.getBoundingClientRect();
		return Math.atan2( ( event.clientY - box.top ) / box.height * DRAWING_HEIGHT - RECORD_Y, ( event.clientX - box.left ) / box.width * DRAWING_WIDTH + DRAWING_LEFT - RECORD_X ) * 180 / Math.PI;
	};
	// The record taken by hand: the music holds, and moving it back and forth scratches.
	const onGrab = ( event ) => {
		hand.held = true;
		hand.angle = handAngle( event );
		hand.time = event.timeStamp;
		hand.scratch ??= makeScratch();
		player.classList.add( 'snow__sound--scratching' );
		record.setPointerCapture( event.pointerId );
		update();
	};
	const onScratch = ( event ) => {
		if ( ! hand.held ) {
			return;
		}
		const angle = handAngle( event );
		const moved = ( ( angle - hand.angle + 540 ) % 360 ) - 180; // the short way round
		hand.turned += moved;
		player.style.setProperty( '--record', hand.turned );
		if ( state.power ) {
			hand.scratch?.move( Math.abs( moved ) / Math.max( 1, event.timeStamp - hand.time ) * audio.volume * snowParam( 'gramophoneScratchVolume', 1 ) );
		}
		// With the needle on it, the record turned by hand moves through the song: forwards the way it plays
		// (clockwise), backwards the other way, and the needle goes in or out with it.
		if ( state.needle !== null && audio.duration > 0 ) {
			state.needle = Math.min( 1, Math.max( 0, state.needle + moved / 360 * secondsPerTurn() / audio.duration ) );
			showNeedle();
		}
		hand.angle = angle;
		hand.time = event.timeStamp;
	};
	const onRelease = () => {
		if ( hand.held ) {
			hand.held = false;
			player.classList.remove( 'snow__sound--scratching' );
			playFromNeedle(); // from where the hand left it
		}
	};
	// The whole player, dragged by its wood to wherever on the page it is wanted (not by its record, arm or controls).
	const drag = { held: false, x: 0, y: 0 };
	const onLift = ( event ) => {
		if ( ! snowParamBool( 'gramophoneDraggable', true ) || event.target.closest( '.snow__sound-record, .snow__sound-arm, button, input' ) !== null ) {
			return;
		}
		const box = player.getBoundingClientRect();
		drag.held = true;
		drag.x = event.clientX - box.left;
		drag.y = event.clientY - box.top;
		player.setPointerCapture( event.pointerId );
	};
	const onCarry = ( event ) => {
		if ( ! drag.held ) {
			return;
		}
		// Kept inside the window.
		const box = player.getBoundingClientRect();
		player.style.left = `${ Math.min( window.innerWidth - box.width, Math.max( 0, event.clientX - drag.x ) ) }px`;
		player.style.top = `${ Math.min( window.innerHeight - box.height, Math.max( 0, event.clientY - drag.y ) ) }px`;
		player.style.bottom = 'auto';
	};
	const onPutDown = () => {
		drag.held = false;
	};
	// The needle follows the song inwards.
	const onTime = () => {
		if ( ! state.held && state.needle !== null && audio.duration > 0 ) {
			state.needle = audio.currentTime / audio.duration;
			showNeedle();
		}
	};
	// The end of the record: the arm goes back to its rest.
	const onEnded = () => {
		state.needle = null;
		showNeedle();
		update();
	};

	player.style.setProperty( '--snow-footer', `${ footerHeight }px` );
	player.hidden = false;
	player.addEventListener( 'pointerdown', onLift );
	player.addEventListener( 'pointermove', onCarry );
	player.addEventListener( 'pointerup', onPutDown );
	player.addEventListener( 'pointercancel', onPutDown );
	showNeedle();
	applySettings();
	volume.value = Math.min( 100, Math.max( 0, snowParam( 'gramophoneVolume', 80 ) ) );
	onVolume();
	document.addEventListener( 'change', onPanel );
	document.addEventListener( 'click', onPanel );
	power.addEventListener( 'click', onPower );
	master.addEventListener( 'click', onMaster );
	volume.addEventListener( 'input', onVolume );
	knobs.forEach( ( knob ) => knob.addEventListener( 'input', onKnob ) );
	arm.addEventListener( 'pointerdown', onTake );
	arm.addEventListener( 'pointermove', onMove );
	arm.addEventListener( 'pointerup', onLetGo );
	arm.addEventListener( 'pointercancel', onLetGo );
	seek.addEventListener( 'input', onSeek );
	record.addEventListener( 'pointerdown', onGrab );
	record.addEventListener( 'pointermove', onScratch );
	record.addEventListener( 'pointerup', onRelease );
	record.addEventListener( 'pointercancel', onRelease );
	audio.addEventListener( 'timeupdate', onTime );
	audio.addEventListener( 'ended', onEnded );

	return () => {
		audio.pause();
		equalizer.context?.close().catch( ( error ) => console.warn( 'The snow page\'s equalizer did not close:', error ) );
		audio.removeEventListener( 'timeupdate', onTime );
		audio.removeEventListener( 'ended', onEnded );
		audio.removeAttribute( 'src' );
		document.removeEventListener( 'change', onPanel );
		document.removeEventListener( 'click', onPanel );
		player.removeEventListener( 'pointerdown', onLift );
		player.removeEventListener( 'pointermove', onCarry );
		player.removeEventListener( 'pointerup', onPutDown );
		player.removeEventListener( 'pointercancel', onPutDown );
		power.removeEventListener( 'click', onPower );
		master.removeEventListener( 'click', onMaster );
		volume.removeEventListener( 'input', onVolume );
		arm.removeEventListener( 'pointerdown', onTake );
		arm.removeEventListener( 'pointermove', onMove );
		arm.removeEventListener( 'pointerup', onLetGo );
		arm.removeEventListener( 'pointercancel', onLetGo );
		seek.removeEventListener( 'input', onSeek );
		record.removeEventListener( 'pointerdown', onGrab );
		record.removeEventListener( 'pointermove', onScratch );
		record.removeEventListener( 'pointerup', onRelease );
		record.removeEventListener( 'pointercancel', onRelease );
		hand.scratch?.close();
	};
}
