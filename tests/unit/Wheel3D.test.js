import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALL_RADIUS, POCKET_DEPTH, REST_RADIUS, pocketCentre } from '../../src/space/BallPhysics.js';
import { Wheel3D, BOARD_SINK, CHIP_SCALE, COIN_TOP, PILE, TRAPDOOR, VAULT, boardStep, chipPile, pileMesh, along, ballFloor, closedTrapdoors, doorCut, feltMoulding, trapdoorMesh, trapdoorSides } from '../../src/space/Wheel3D.js';

test( 'the posts and slats round the table stand evenly, none crowded against another where the outline closes or turns a corner', () => {
	for ( const [ out, apart ] of [ [ -0.25, 1.1 ], [ -0.62, 0.24 ] ] ) {
		const points = along( [ -1.9, -1.9, 6.6, 1.9 ], out, apart );
		const gaps = points.map( ( { at }, index ) => {
			const next = points[ ( index + 1 ) % points.length ].at;
			return Math.hypot( next[ 0 ] - at[ 0 ], next[ 1 ] - at[ 1 ] );
		} );
		assert.ok( Math.min( ...gaps ) > apart * 0.6, `${ apart }: closest ${ Math.min( ...gaps ) }` );
		// Round a sharp inner corner the straight line between two is shorter than the way along the outline.
		assert.ok( Math.max( ...gaps ) < apart * 1.25, `${ apart }: farthest ${ Math.max( ...gaps ) }` );
	}
} );

test( 'a gold moulding runs round the felt, over its edge, never far onto it', () => {
	const felt = [ 1.55, -1, 6.4, 1 ];
	const { vertices, indices } = feltMoulding( felt );
	const points = [];
	for ( let index = 0; index < vertices.length; index += 8 ) {
		points.push( vertices.slice( index, index + 3 ) );
	}
	assert.ok( indices.every( ( index ) => index < points.length ) );
	// Every point is near the felt's edge, inside or out (the rounded corners reach a little further onto it).
	for ( const [ x, , z ] of points ) {
		const outside = Math.max( felt[ 0 ] - x, x - felt[ 2 ], felt[ 1 ] - z, z - felt[ 3 ] );
		assert.ok( outside > -0.06 && outside < 0.06, `${ x }, ${ z }: ${ outside }` );
	}
} );

// The wheels of the games: mini (0 to 12), French (one 0), American (0, 00), triple zero.
const SLOT_COUNTS = [ 13, 37, 38, 39 ];
const FLOOR = -POCKET_DEPTH;
// A point of the wheel in the frame of the pocket whose middle is at this angle: x out along its middle, z across.
const inPocket = ( [ x, y, z ], angle ) => [ x * Math.cos( angle ) + z * Math.sin( angle ), y, z * Math.cos( angle ) - x * Math.sin( angle ) ];
const pointsOf = ( mesh ) => Array.from( { length: mesh.vertices.length / 8 }, ( _, index ) => mesh.vertices.slice( index * 8, index * 8 + 3 ) );
const sideAt = ( sides, x ) => sides[ 0 ] + ( sides[ 1 ] - sides[ 0 ] ) * ( x - TRAPDOOR.inner ) / ( TRAPDOOR.outer - TRAPDOOR.inner );

test( 'under the whole wheel lies a heap of small roulette chips (a quarter of those on the betting table), thrown in at random', () => {
	const pile = chipPile();
	assert.deepEqual( chipPile(), pile, 'the same heap in every frame' );
	assert.ok( pile.length >= 900, `${ pile.length } chips` );
	assert.ok( Math.abs( PILE.radius - 25 / 2000 * CHIP_SCALE * 4.45 * 0.25 ) < 1e-9, 'a quarter of a chip on the betting table' );
	const pictures = Object.fromEntries( [ 1, 2, 5, 10, 20, 30, 50, 100, 200, 500 ].map( ( value ) => [ value, { u: 0.5, v: 0.5, radius: 0.02 } ] ) );
	for ( const piece of pileMesh( pictures, 1.2 ) ) {
		assert.ok( piece.vertices.length / 8 < 65536, 'each piece fits 16-bit indices' );
	}
	assert.ok( CHIP_SCALE < 1.5, 'a little smaller than they were' );
	const ring = new Set();
	for ( const { centre: [ x, y, z ], tilt, value } of pile ) {
		const out = Math.hypot( x, z );
		assert.ok( out > VAULT.inner && out < VAULT.outer, `${ out } from the axis` );
		assert.ok( y + PILE.reach( tilt ) <= COIN_TOP + 1e-9 && y - PILE.reach( tilt ) >= FLOOR - TRAPDOOR.depth - 1e-9, `${ y } high` );
		assert.ok( [ 1, 2, 5, 10, 20, 30, 50, 100, 200, 500 ].includes( value ) );
		ring.add( Math.floor( ( Math.atan2( z, x ) + Math.PI ) / ( Math.PI * 2 ) * 13 ) );
	}
	assert.equal( ring.size, 13, 'all the way round' );
	// A heap, not a layer: chips lie on chips.
	assert.ok( pile.filter( ( chip ) => chip.centre[ 1 ] - PILE.reach( chip.tilt ) > FLOOR - TRAPDOOR.depth + 0.001 ).length > pile.length * 0.2 );
	// Thrown, not laid out: their places, tilts and values all differ.
	assert.ok( new Set( pile.map( ( chip ) => chip.tilt.toFixed( 5 ) ) ).size > pile.length * 0.8 );
	assert.ok( new Set( pile.map( ( chip ) => chip.value ) ).size >= 6 );
	// None cuts into another: where two lie over each other, one lies wholly above the other.
	for ( let a = 0; a < pile.length; a++ ) {
		for ( let b = a + 1; b < pile.length; b++ ) {
			const [ one, two ] = [ pile[ a ], pile[ b ] ];
			if ( Math.hypot( one.centre[ 0 ] - two.centre[ 0 ], one.centre[ 2 ] - two.centre[ 2 ] ) < 2 * PILE.radius ) {
				const apart = Math.abs( one.centre[ 1 ] - two.centre[ 1 ] );
				assert.ok( apart >= PILE.reach( one.tilt ) + PILE.reach( two.tilt ) - 1e-9, `chips ${ a } and ${ b } cut into each other` );
			}
		}
	}
} );

test( 'the chips hide the gold floor of the vault: no bare floor shows between them', () => {
	const pile = chipPile();
	let bare = 0;
	let points = 0;
	for ( let ring = 0; ring < 40; ring++ ) {
		const out = VAULT.inner + PILE.radius + ( ring + 0.5 ) / 40 * ( VAULT.outer - VAULT.inner - 2 * PILE.radius );
		for ( let step = 0; step < 720; step++ ) {
			const [ x, z ] = [ Math.cos( step / 720 * Math.PI * 2 ) * out, Math.sin( step / 720 * Math.PI * 2 ) * out ];
			// A tipped chip still covers at least a circle of its radius × cos(tilt) seen from above.
			bare += pile.some( ( { centre, tilt } ) => Math.hypot( centre[ 0 ] - x, centre[ 2 ] - z ) < PILE.radius * Math.cos( tilt ) ) ? 0 : 1;
			points++;
		}
	}
	assert.ok( bare / points < 0.002, `${ ( bare / points * 100 ).toFixed( 2 ) }% of the floor bare` );
} );

test( 'the opening of a trapdoor stays clear of the frets and is wide enough for the ball', () => {
	for ( const slots of SLOT_COUNTS ) {
		const sides = trapdoorSides( slots );
		// The fret's face, across from the middle of the pocket, at the inner end (where the pocket is narrowest).
		const fret = TRAPDOOR.inner * Math.tan( Math.PI / slots ) - 0.0045;
		assert.ok( sides[ 0 ] < fret, `${ slots } pockets: ${ sides[ 0 ] } reaches the fret at ${ fret }` );
		assert.ok( sides[ 0 ] <= sides[ 1 ] );
	}
} );

test( 'trapdoor doors and their hinges open inside the hole: never into its walls, the floor, the coins or each other', () => {
	for ( const slots of SLOT_COUNTS ) {
		const sides = trapdoorSides( slots );
		const shapes = ( open ) => trapdoorMesh( 1.2, open, slots, 0.4 );
		const shut = shapes( 0 );
		for ( const open of [ 0.01, 0.2, 0.5, 0.8, 1, [ 0.3, 1 ], [ 1, 0.05 ] ] ) {
			const meshes = shapes( open );
			for ( const name of [ 'doors', 'doorEdges', 'hinges' ] ) {
				assert.equal( meshes[ name ].vertices.length, shut[ name ].vertices.length, `${ name }: the same shape at every opening` );
			}
			for ( const name of [ 'doors', 'doorEdges', 'hinges' ] ) {
				const points = pointsOf( meshes[ name ] );
				points.forEach( ( point, index ) => {
					const [ x, y, z ] = inPocket( point, 1.2 );
					const side = index < points.length / 2 ? -1 : 1; // the first door's half of the shapes, then the other's
					const where = `${ slots } pockets, open ${ open }, ${ name } at ${ [ x, y, z ].map( ( value ) => value.toFixed( 4 ) ) }`;
					assert.ok( x > TRAPDOOR.inner + 1e-4 && x < TRAPDOOR.outer - 1e-4, `${ where }: through an end wall` );
					assert.ok( Math.abs( z ) < sideAt( sides, x ) - 5e-5, `${ where }: through a side wall` );
					// The hinges' pins show a little over the floor they are set in; the doors never rise over it.
					assert.ok( y <= FLOOR + ( name === 'hinges' ? 0.0012 : 1e-9 ), `${ where }: above the floor` );
					assert.ok( y > COIN_TOP + 0.002, `${ where }: in the coins` );
					assert.ok( z * side > 1e-5, `${ where }: past the middle, into the other door` );
				} );
			}
		}
	}
} );

test( 'the ball lies on the shut doors, sinks with them as they open and drops between them, touching neither', () => {
	for ( const slots of SLOT_COUNTS ) {
		assert.ok( Math.abs( ballFloor( [ 0, 0 ], slots ) ) < 1e-3, 'on the shut doors as on the floor' );
		let before = 0;
		for ( let open = 0; open <= 1.0001; open += 0.05 ) {
			const floor = ballFloor( [ open, open ], slots );
			assert.ok( floor <= before + 1e-9, `${ slots } pockets: the ball rises at ${ open }` );
			before = floor;
		}
		assert.equal( ballFloor( [ 1, 1 ], slots ), -Infinity, `${ slots } pockets: the open doors hold the ball` );
		// Wide open, the doors hang down the walls, further from the ball's path than its radius. Their tops face the
		// middle: four points across each door at its inner end, then four at its outer end; between them where the ball falls.
		const tops = pointsOf( trapdoorMesh( 0, 1, slots, 0.4 ).doors ).map( ( point ) => inPocket( point, 0 ) );
		for ( let index = 0; index < tops.length; index++ ) {
			if ( index % 8 < 4 ) {
				const [ near, far ] = [ tops[ index ], tops[ index + 4 ] ];
				const across = near[ 2 ] + ( far[ 2 ] - near[ 2 ] ) * ( REST_RADIUS - near[ 0 ] ) / ( far[ 0 ] - near[ 0 ] );
				assert.ok( Math.abs( across ) > BALL_RADIUS + 0.001, `${ slots } pockets: a door ${ across } from the ball's path` );
			}
		}
	}
} );

test( 'every pocket has its doors and hinges, shut, each pocket the same shape: the floor is cut where the doors lie', () => {
	for ( const slots of SLOT_COUNTS ) {
		const all = closedTrapdoors( slots, 0.4 );
		const cut = doorCut( slots );
		for ( const name of [ 'doors', 'hinges' ] ) {
			const { vertices, indices } = all[ name ];
			assert.equal( indices.length, all.perPocket[ name ] * slots, `${ name }: as many for every pocket` );
			assert.ok( vertices.length / 8 < 65536, `${ name }: fits 16-bit indices` );
		}
		const pocketOf = ( point ) => ( Math.round( ( Math.atan2( point[ 2 ], point[ 0 ] ) + Math.PI / 2 ) / ( Math.PI * 2 / slots ) - 0.5 ) % slots + slots ) % slots;
		const doors = pointsOf( all.doors );
		const perPocket = doors.length / slots;
		doors.forEach( ( point, index ) => {
			const pocket = Math.floor( index / perPocket );
			assert.equal( pocketOf( point ), pocket, `${ slots } pockets: a door of pocket ${ pocket } lies in another` );
			const [ x, y, z ] = inPocket( point, pocketCentre( pocket, slots ) );
			assert.ok( Math.abs( y - FLOOR ) < 1e-9, 'shut: level with the floor' );
			// The cut in the floor is just the doors: from their hinged edges, in from the hole's sides by the hinges.
			const edge = cut[ 0 ] + ( cut[ 1 ] - cut[ 0 ] ) * ( x - TRAPDOOR.inner ) / ( TRAPDOOR.outer - TRAPDOOR.inner );
			assert.ok( Math.abs( z ) <= edge + 1e-9, `${ slots } pockets: a door ${ z } across, its cut ${ edge }` );
		} );
		assert.ok( cut[ 0 ] < trapdoorSides( slots )[ 0 ] - TRAPDOOR.hinge.radius, 'the hinges lie in the floor beside the cut' );
	}
} );

test( 'each door is framed by a thin gold strip on its top, round all four edges', () => {
	for ( const slots of SLOT_COUNTS ) {
		const shut = trapdoorMesh( 0, 0, slots, 0.4 );
		const gold = pointsOf( shut.hinges ).map( ( point ) => inPocket( point, 0 ) );
		// Each door's top is four points across it at its inner end, then four at its outer end: its corners are the first and last of each four.
		const doors = pointsOf( shut.doors ).map( ( point ) => inPocket( point, 0 ) ).filter( ( _, index ) => index % 4 === 0 || index % 4 === 3 );
		// Over every corner of the shut doors' tops lies gold, a hair over the top.
		for ( const [ x, , z ] of doors ) {
			const over = gold.filter( ( point ) => Math.hypot( point[ 0 ] - x, point[ 2 ] - z ) < 0.0015 && point[ 1 ] > FLOOR && point[ 1 ] < FLOOR + 0.0006 );
			assert.ok( over.length > 0, `${ slots } pockets: no gold over the door's corner at ${ x }, ${ z }` );
		}
	}
} );

test( 'the betting table is sunk into the felt: a step of felt goes down to it on all four sides, facing in', () => {
	const area = { x: [ 1, 3 ], z: [ -0.5, 0.5 ] };
	const points = pointsOf( boardStep( area ) );
	assert.equal( points.length, 16, 'four walls' );
	const heights = [ ...new Set( points.map( ( [ , y ] ) => y.toFixed( 6 ) ) ) ].map( Number ).sort();
	assert.ok( Math.abs( Math.abs( heights[ 1 ] - heights[ 0 ] ) - BOARD_SINK ) < 1e-9, 'as deep as the board is sunk' );
	const { vertices } = boardStep( area );
	for ( let index = 0; index < vertices.length; index += 8 ) {
		const [ x, , z, nx, , nz ] = vertices.slice( index, index + 6 );
		// Facing in: from the wall towards the middle of the board.
		assert.ok( nx * ( 2 - x ) + nz * ( 0 - z ) > 0, `a wall at ${ x }, ${ z } faces out` );
	}
} );

// A WebGL context that draws nothing and counts: the indices of every buffer it is given, and of every draw.
function countingGl() {
	const drawn = [];
	let largest = 0;
	const gl = new Proxy( {}, { get( _, name ) {
		if ( typeof name === 'string' && /^[A-Z][A-Z_0-9]*$/.test( name ) ) {
			return name;
		}
		return ( ...args ) => {
			if ( name === 'drawElements' ) {
				drawn.push( args[ 1 ] );
			} else if ( name === 'bufferData' && args[ 0 ] === 'ELEMENT_ARRAY_BUFFER' ) {
				largest = Math.max( largest, ...args[ 1 ] );
			}
			return /^create/.test( name ) || name === 'getUniformLocation' ? {} : { getAttribLocation: 0, getExtension: null, isProgram: false }[ name ] ?? true;
		};
	} } );
	return { gl, drawn, largest: () => largest };
}
const wheelIn = ( gl, coarse ) => new Wheel3D( {}, 512, { slots: 37, gl, coarse } );
const across = { matrix: [ 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 ], eye: [ 0, 3, 6 ], lamp: [ 0, 5, 0 ] };

test( 'a coarse wheel (the hall\'s) has fewer facets round it than a table\'s own, and a far shape set that a fine one lacks', () => {
	const fine = countingGl();
	const coarse = countingGl();
	const [ near, hall ] = [ wheelIn( fine.gl, false ), wheelIn( coarse.gl, true ) ];
	for ( const name of [ 'bowl', 'bowlGold', 'wheelGold', 'innerRing' ] ) {
		assert.ok( hall.shapes[ name ].count < near.shapes[ name ].count, `${ name }: ${ hall.shapes[ name ].count } < ${ near.shapes[ name ].count }` );
	}
	assert.equal( near.far, undefined );
	assert.deepEqual( Object.keys( hall.far ), [ 'wheel', 'bowl', 'gold' ] );
	assert.ok( hall.far.wheel.count < hall.shapes.wheel.count && hall.far.bowl.count < hall.shapes.bowl.count );
	assert.ok( Math.max( fine.largest(), coarse.largest() ) < 65536, 'every index fits the 16-bit index buffers' );
} );

test( 'from afar a coarse wheel is drawn with its three large shapes only; a fine wheel asked so is drawn whole', () => {
	const { gl, drawn } = countingGl();
	const hall = wheelIn( gl, true );
	drawn.length = 0;
	hall.drawIn( new Float32Array( 16 ), across, { far: true } );
	assert.deepEqual( drawn, [ hall.far.wheel.count, hall.far.bowl.count, hall.far.gold.count ] );
	const farIndices = drawn.reduce( ( sum, count ) => sum + count, 0 );
	drawn.length = 0;
	hall.drawIn( new Float32Array( 16 ), across, { far: false } );
	assert.ok( drawn.length > 3 && drawn.reduce( ( sum, count ) => sum + count, 0 ) > farIndices * 2, 'near: every part, many more indices' );
	const fine = countingGl();
	const near = wheelIn( fine.gl, false );
	fine.drawn.length = 0;
	near.drawIn( new Float32Array( 16 ), across, { far: true } );
	assert.ok( fine.drawn.length > 3, 'a fine wheel has no far shapes: drawn whole' );
} );

// A WebGL context that keeps what each program was sent: every shader's source, every program's uniforms, and at
// every draw the program in use with the uniforms it holds then (and every uniform's newest value, whatever program
// it was sent to: what one program for all materials would hold).
function programGl() {
	const draws = [];
	const newest = {};
	let used = null;
	const gl = new Proxy( {}, { get( _, name ) {
		if ( typeof name === 'string' && /^[A-Z][A-Z_0-9]*$/.test( name ) ) {
			return name;
		}
		return ( ...args ) => {
			if ( name === 'createProgram' ) {
				return { shaders: [], uniforms: {} };
			}
			if ( name === 'createShader' ) {
				return { type: args[ 0 ] };
			}
			if ( name === 'shaderSource' ) {
				args[ 0 ].source = args[ 1 ];
			} else if ( name === 'attachShader' ) {
				args[ 0 ].shaders.push( args[ 1 ] );
			} else if ( name === 'getUniformLocation' ) {
				return { program: args[ 0 ], name: args[ 1 ] };
			} else if ( name === 'useProgram' ) {
				used = args[ 0 ];
			} else if ( /^uniform/.test( name ) ) {
				const [ location, ...value ] = args;
				assert.equal( location.program, used, `${ location.name } is sent to the program in use` );
				location.program.uniforms[ location.name ] = JSON.stringify( value );
				newest[ location.name ] = JSON.stringify( value );
			} else if ( name === 'drawElements' ) {
				draws.push( { program: used, held: { ...used.uniforms }, newest: { ...newest } } );
			}
			return { getAttribLocation: 0, getExtension: null }[ name ] ?? true;
		};
	} } );
	return { gl, draws };
}

test( 'every material is drawn by a program of its own (its kind fixed in the shader), holding the newest value of every uniform, with two wheels in one scene too', () => {
	const { gl, draws } = programGl();
	const [ french, mini ] = [ new Wheel3D( {}, 512, { slots: 37, gl } ), new Wheel3D( {}, 300, { slots: 13, gl, coarse: true } ) ];
	const ball = { x: 0.5, y: -0.08, z: 0.2 };
	for ( const [ wheel, turn ] of [ [ french, 0.3 ], [ mini, 1.1 ], [ french, 0.4 ], [ mini, 1.2 ] ] ) {
		wheel.drawIn( new Float32Array( 16 ).fill( turn ), { ...across, eye: [ turn, 3, 6 ] }, { turn, ball } );
	}
	mini.boardIn( new Float32Array( 16 ), across ); // no board: draws nothing, changes nothing
	assert.ok( draws.length > 20, `${ draws.length } draws` );
	const kinds = new Set();
	for ( const { program, held, newest } of draws ) {
		const fragment = program.shaders.find( ( { type } ) => type === 'FRAGMENT_SHADER' ).source;
		const kind = fragment.match( /const float uKind = (\d+)\.0;/ );
		assert.ok( kind && ! /uniform float uKind/.test( fragment ), 'the kind is fixed in the shader' );
		kinds.add( kind[ 1 ] );
		assert.deepEqual( held, newest, `kind ${ kind[ 1 ] } holds every uniform as last set` );
	}
	assert.ok( kinds.size >= 4, `${ [ ...kinds ] } materials` );
	assert.equal( new Set( draws.map( ( { program } ) => program ) ).size, kinds.size, 'one program per material, shared by both wheels' );
} );
