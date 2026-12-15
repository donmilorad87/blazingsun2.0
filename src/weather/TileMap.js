import { tilesInView, tileAt } from './forecast.js';

const TILE_PX = 256;
const KEY_STEP_PX = 80;

/**
 * A map of 256 px tiles (Web Mercator) that can be dragged, moved with the arrow keys and zoomed between two zooms:
 * a base map with a weather layer over it and a pin on a place. Only the tiles in view are asked for.
 *
 * Its element holds [data-map-world] (moved as one) with [data-map-base], [data-map-layer] and [data-map-pin] in
 * it. `base` and `layer` give a tile's address from ( zoom, x, y ); `layer` may be replaced (setLayer()).
 */
export class TileMap {
	constructor( element, { minZoom, maxZoom, base, layer, onZoom = () => {} } ) {
		Object.assign( this, { element, minZoom, maxZoom, onZoom, zoom: maxZoom, place: null, centre: { x: 0, y: 0 }, drag: null } );
		this.world = element.querySelector( '[data-map-world]' );
		this.pin = element.querySelector( '[data-map-pin]' );
		// Per layer: where its tiles go, their address, and the ones on the page by "zoom/column/row".
		this.layers = [
			{ box: element.querySelector( '[data-map-base]' ), address: base, tiles: new Map() },
			{ box: element.querySelector( '[data-map-layer]' ), address: layer, tiles: new Map() },
		];
	}

	init() {
		const { element } = this;
		element.addEventListener( 'pointerdown', ( event ) => {
			if ( event.button !== 0 || event.target.closest( 'button' ) ) {
				return;
			}
			element.setPointerCapture( event.pointerId );
			this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
		} );
		element.addEventListener( 'pointermove', ( event ) => {
			if ( this.drag?.id !== event.pointerId ) {
				return;
			}
			this.moveBy( this.drag.x - event.clientX, this.drag.y - event.clientY );
			Object.assign( this.drag, { x: event.clientX, y: event.clientY } );
		} );
		[ 'pointerup', 'pointercancel' ].forEach( ( type ) => element.addEventListener( type, () => {
			this.drag = null;
		} ) );
		element.addEventListener( 'keydown', ( event ) => {
			const steps = { ArrowLeft: [ -1, 0 ], ArrowRight: [ 1, 0 ], ArrowUp: [ 0, -1 ], ArrowDown: [ 0, 1 ] }[ event.key ];
			if ( steps && event.target === element ) {
				event.preventDefault(); // the page does not scroll with the map
				this.moveBy( steps[ 0 ] * KEY_STEP_PX, steps[ 1 ] * KEY_STEP_PX );
			}
		} );
		// Its size changes with the window and when it fills the screen.
		new ResizeObserver( () => this.render() ).observe( element );
	}

	/** Shows a place: in the middle, under the pin, at the nearest zoom. */
	setPlace( latitude, longitude ) {
		this.place = { latitude, longitude };
		this.zoom = this.maxZoom;
		this.centre = this.pixelsOf( this.place );
		this.onZoom( this.zoom );
		this.render();
	}

	/** Another weather layer: `address` gives its tiles. */
	setLayer( address ) {
		const layer = this.layers[ 1 ];
		layer.address = address;
		layer.tiles.clear();
		layer.box.replaceChildren();
		this.render();
	}

	/** Where a place is on the whole map of the zoom, in px from its left and top. */
	pixelsOf( { latitude, longitude } ) {
		const tile = tileAt( latitude, longitude, this.zoom );
		return { x: ( tile.x + tile.fx ) * TILE_PX, y: ( tile.y + tile.fy ) * TILE_PX };
	}

	moveBy( x, y ) {
		this.centre.x += x;
		this.centre.y += y;
		this.render();
	}

	/** Nearer (1) or further (-1), around the middle of what is shown; nothing past the two ends. */
	zoomBy( step ) {
		const zoom = Math.min( this.maxZoom, Math.max( this.minZoom, this.zoom + step ) );
		const scale = 2 ** ( zoom - this.zoom );
		this.zoom = zoom;
		this.centre = { x: this.centre.x * scale, y: this.centre.y * scale };
		this.onZoom( zoom );
		this.render();
	}

	render() {
		if ( ! this.place ) {
			return;
		}
		const { width, height } = this.element.getBoundingClientRect();
		const size = TILE_PX * ( 2 ** this.zoom );
		// Never past the poles: the map's top and bottom stay at the window's, at the least.
		this.centre.y = size <= height ? size / 2 : Math.min( size - ( height / 2 ), Math.max( height / 2, this.centre.y ) );
		this.world.style.transform = `translate(${ Math.round( ( width / 2 ) - this.centre.x ) }px, ${ Math.round( ( height / 2 ) - this.centre.y ) }px)`;
		const wanted = tilesInView( { centreX: this.centre.x, centreY: this.centre.y, zoom: this.zoom, width, height } );
		this.layers.forEach( ( layer ) => this.fill( layer, wanted ) );
		// The pin on the copy of the world that is nearest to the middle (the world goes round).
		const pin = this.pixelsOf( this.place );
		const turns = Math.round( ( this.centre.x - pin.x ) / size );
		this.pin.style.transform = `translate(${ Math.round( pin.x + ( turns * size ) ) }px, ${ Math.round( pin.y ) }px) translate(-50%, -50%)`;
	}

	/** The tiles in view are on the page, each asked once; the others are taken away. */
	fill( layer, wanted ) {
		const keys = new Set();
		for ( const { column, row, x, y } of wanted ) {
			const key = `${ this.zoom }/${ column }/${ row }`;
			keys.add( key );
			if ( ! layer.tiles.has( key ) ) {
				const picture = Object.assign( new Image( TILE_PX, TILE_PX ), { alt: '', decoding: 'async', draggable: false } );
				picture.style.transform = `translate(${ column * TILE_PX }px, ${ row * TILE_PX }px)`;
				picture.addEventListener( 'error', () => picture.removeAttribute( 'src' ) ); // a missing tile leaves its room empty
				picture.src = layer.address( this.zoom, x, y );
				layer.tiles.set( key, picture );
				layer.box.append( picture );
			}
		}
		for ( const [ key, picture ] of layer.tiles ) {
			if ( ! keys.has( key ) ) {
				picture.remove();
				layer.tiles.delete( key );
			}
		}
	}
}
