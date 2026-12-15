import { cloudPixels, seededRandom, CLOUD_KINDS, BLANKET } from './cloudPicture.js';

// Paints clouds off the page's own thread (CloudLayer.js asks): a cloud takes a tenth of a second or more, and
// the page must not stand still for it. Asked with { id, width, kind (its place in CLOUD_KINDS, or -1 for
// the blanket behind a full cover), seed }.
self.addEventListener( 'message', ( { data: { id, width, kind, seed } } ) => {
	const what = kind === -1 ? BLANKET : CLOUD_KINDS[ kind ];
	if ( ! what || ! Number.isInteger( width ) || width < 1 || width > 4096 ) {
		return;
	}
	const picture = cloudPixels( width, what, seededRandom( seed ) );
	self.postMessage( { id, ...picture }, [ picture.data.buffer ] );
} );
