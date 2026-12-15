import { h } from '../admin/dom.js';

/** The side of the square picture the camera hands over, in pixels (the server keeps 256). */
const SIDE_PX = 512;

/**
 * "Take a picture" on the settings page: the device's camera in a dialog, and its picture (the middle square of
 * what the camera sees) as a JPEG file. The camera runs only while the dialog is open.
 */
export class CameraDialog {
	/** Whether this browser can open a camera at all (needs HTTPS or localhost). */
	static supported() {
		return Boolean( navigator.mediaDevices?.getUserMedia ) && typeof HTMLDialogElement === 'function';
	}

	/** @param {function(File): Promise<void>} onPicture gets the picture that was taken */
	constructor( onPicture ) {
		this.onPicture = onPicture;
		this.stream = null;
		this.video = h( 'video', { class: 'account__camera-video', autoplay: true, playsInline: true, muted: true, 'aria-label': 'What your camera sees' } );
		this.take = h( 'button', { type: 'button', class: 'chat__button chat__button--primary', disabled: true, onClick: () => this.#take() }, 'Take picture' );
		this.element = h( 'dialog', { class: 'account__camera chat__panel', 'aria-labelledby': 'camera-title', onClose: () => this.#stop() },
			h( 'h2', { id: 'camera-title', text: 'Take a picture' } ),
			this.video,
			h( 'div', { class: 'chat__actions' }, this.take, h( 'button', { type: 'button', class: 'chat__button', onClick: () => this.element.close() }, 'Cancel' ) ),
		);
	}

	/** Asks for the camera and shows it; rejects when the visitor or the device says no. */
	async open() {
		this.stream = await navigator.mediaDevices.getUserMedia( { video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false } );
		this.video.srcObject = this.stream;
		this.video.addEventListener( 'loadedmetadata', () => ( this.take.disabled = false ), { once: true } );
		this.element.showModal();
	}

	#stop() {
		this.stream?.getTracks().forEach( ( track ) => track.stop() );
		this.stream = null;
		this.video.srcObject = null;
		this.take.disabled = true;
	}

	async #take() {
		const { videoWidth, videoHeight } = this.video;
		const side = Math.min( videoWidth, videoHeight );
		const canvas = h( 'canvas', { width: SIDE_PX, height: SIDE_PX } );
		canvas.getContext( '2d' ).drawImage( this.video, ( videoWidth - side ) / 2, ( videoHeight - side ) / 2, side, side, 0, 0, SIDE_PX, SIDE_PX );
		const blob = await new Promise( ( resolve ) => canvas.toBlob( resolve, 'image/jpeg', 0.9 ) );
		this.element.close();
		if ( ! blob ) {
			throw new Error( 'The picture could not be taken' );
		}
		await this.onPicture( new File( [ blob ], 'camera.jpg', { type: 'image/jpeg' } ) );
	}
}
