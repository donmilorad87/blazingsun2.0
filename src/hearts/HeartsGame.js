/**
 * Hearts for four: pass three cards, follow suit, avoid hearts (1 point each) and the queen of spades (13).
 * Pure logic, no DOM: tested in tests/unit. A card is {suit 0–3 (♠ ♥ ♦ ♣), rank 2–14 (ace high)}.
 * Players sit clockwise: 0 South (the human), 1 West, 2 North, 3 East.
 */
export const SPADES = 0;
export const HEARTS = 1;
export const DIAMONDS = 2;
export const CLUBS = 3;
export const PLAYERS = 4;
export const HAND_SIZE = 13;
export const LIMIT = 100;
const QUEEN = 12;
const MOON = 26;
const PASS_COUNT = 3;
const PHASES = [ 'pass', 'play', 'scored', 'over' ];

/** Seat offsets of the pass target per hand, in turn: left, right, across, no pass. */
export const PASS_OFFSETS = [ 1, 3, 2, 0 ];

// Hands are shown ♣ ♦ ♠ ♥ so the colours alternate.
const SUIT_ORDER = [ 2, 3, 1, 0 ];

export const sameCard = ( a, b ) => a.suit === b.suit && a.rank === b.rank;
export const cardPoints = ( card ) => {
	if ( card.suit === HEARTS ) {
		return 1;
	}
	return card.suit === SPADES && card.rank === QUEEN ? 13 : 0;
};
const isCard = ( card ) => card !== null && typeof card === 'object'
	&& Number.isInteger( card.suit ) && card.suit >= 0 && card.suit < 4 && Number.isInteger( card.rank ) && card.rank >= 2 && card.rank <= 14;
const isSeat = ( player ) => Number.isInteger( player ) && player >= 0 && player < PLAYERS;
const byDisplay = ( a, b ) => SUIT_ORDER[ a.suit ] - SUIT_ORDER[ b.suit ] || a.rank - b.rank;

/** What each player adds for a hand: the points taken, or 26 to the other three when one took all 26. */
export function scoreHand( taken ) {
	if ( ! Array.isArray( taken ) || taken.length !== PLAYERS || taken.reduce( ( sum, points ) => sum + points, 0 ) !== MOON ) {
		throw new RangeError( 'A hand hands out exactly 26 points among four players.' );
	}
	const moon = taken.indexOf( MOON );
	return moon === -1 ? [ ...taken ] : taken.map( ( _, player ) => ( player === moon ? 0 : MOON ) );
}

export class HeartsGame {
	/** @param {function(): number} random values in [0, 1); injectable for tests */
	constructor( random = Math.random ) {
		this.random = random;
		this.scores = [ 0, 0, 0, 0 ];
		this.history = [];
		this.handNumber = 0;
		this.deal();
	}

	get passOffset() {
		return PASS_OFFSETS[ this.handNumber % PASS_OFFSETS.length ];
	}

	get over() {
		return this.phase === 'over';
	}

	/** The players with the lowest score (more than one on a tie). */
	get winners() {
		const best = Math.min( ...this.scores );
		return this.scores.flatMap( ( score, player ) => ( score === best ? [ player ] : [] ) );
	}

	/** Shuffles and deals a fresh hand; play starts at once on a no-pass hand. */
	deal() {
		const deck = [];
		for ( let suit = 0; suit < 4; suit++ ) {
			for ( let rank = 2; rank <= 14; rank++ ) {
				deck.push( { suit, rank } );
			}
		}
		// Fisher–Yates.
		for ( let i = deck.length - 1; i > 0; i-- ) {
			const j = Math.min( i, Math.floor( this.random() * ( i + 1 ) ) );
			[ deck[ i ], deck[ j ] ] = [ deck[ j ], deck[ i ] ];
		}
		this.hands = Array.from( { length: PLAYERS }, ( _, player ) => deck.slice( player * HAND_SIZE, ( player + 1 ) * HAND_SIZE ).sort( byDisplay ) );
		this.trick = [];
		this.lastTrick = null;
		this.tricksPlayed = 0;
		this.heartsBroken = false;
		this.taken = [ 0, 0, 0, 0 ];
		this.leader = 0;
		this.turn = 0;
		this.phase = 'pass';
		if ( this.passOffset === 0 ) {
			this.startPlay();
		}
	}

	startPlay() {
		this.phase = 'play';
		this.leader = this.hands.findIndex( ( hand ) => hand.some( ( card ) => card.suit === CLUBS && card.rank === 2 ) );
		this.turn = this.leader;
	}

	/** The seat `player` passes to this hand. */
	passTarget( player ) {
		return ( player + this.passOffset ) % PLAYERS;
	}

	/** Swaps everyone's three chosen cards at once. `choices[player]` is that player's three cards. */
	pass( choices ) {
		if ( this.phase !== 'pass' ) {
			throw new RangeError( 'Not the passing phase.' );
		}
		if ( ! Array.isArray( choices ) || choices.length !== PLAYERS ) {
			throw new RangeError( 'Every player passes.' );
		}
		choices.forEach( ( chosen, player ) => {
			const valid = Array.isArray( chosen ) && chosen.length === PASS_COUNT && chosen.every( isCard )
				&& chosen.every( ( card, i ) => this.holds( player, card ) && chosen.findIndex( ( other ) => sameCard( other, card ) ) === i );
			if ( ! valid ) {
				throw new RangeError( `Player ${ player } must pass three different cards from their hand.` );
			}
		} );
		const kept = this.hands.map( ( hand, player ) => hand.filter( ( card ) => ! choices[ player ].some( ( c ) => sameCard( c, card ) ) ) );
		choices.forEach( ( chosen, player ) => {
			kept[ this.passTarget( player ) ].push( ...chosen.map( ( card ) => ( { suit: card.suit, rank: card.rank } ) ) );
		} );
		this.hands = kept.map( ( hand ) => hand.sort( byDisplay ) );
		this.startPlay();
	}

	holds( player, card ) {
		return this.hands[ player ].some( ( held ) => sameCard( held, card ) );
	}

	/** The cards `player` may play now (empty when it is not their turn). */
	legalMoves( player ) {
		if ( this.phase !== 'play' || player !== this.turn ) {
			return [];
		}
		const hand = this.hands[ player ];
		const first = this.tricksPlayed === 0;
		if ( this.trick.length === 0 ) {
			if ( first ) {
				return hand.filter( ( card ) => card.suit === CLUBS && card.rank === 2 );
			}
			const leads = hand.filter( ( card ) => card.suit !== HEARTS );
			return this.heartsBroken || leads.length === 0 ? [ ...hand ] : leads;
		}
		const following = hand.filter( ( card ) => card.suit === this.trick[ 0 ].card.suit );
		if ( following.length ) {
			return following;
		}
		const safe = hand.filter( ( card ) => cardPoints( card ) === 0 );
		return first && safe.length ? safe : [ ...hand ];
	}

	/**
	 * Plays `card` for `player`. When it completes the trick: who took it, its points, and whether the hand is over.
	 *
	 * @return {{winner: number, points: number, handOver: boolean} | {winner: -1, points: 0, handOver: false}}
	 */
	play( player, card ) {
		if ( ! isSeat( player ) || ! isCard( card ) || ! this.legalMoves( player ).some( ( legal ) => sameCard( legal, card ) ) ) {
			throw new RangeError( 'That card cannot be played now.' );
		}
		const index = this.hands[ player ].findIndex( ( held ) => sameCard( held, card ) );
		const [ played ] = this.hands[ player ].splice( index, 1 );
		this.trick.push( { player, card: played } );
		this.heartsBroken ||= played.suit === HEARTS;
		if ( this.trick.length < PLAYERS ) {
			this.turn = ( this.turn + 1 ) % PLAYERS;
			return { winner: -1, points: 0, handOver: false };
		}
		return this.finishTrick();
	}

	finishTrick() {
		const led = this.trick[ 0 ].card.suit;
		const top = this.trick.reduce( ( best, entry ) => ( entry.card.suit === led && entry.card.rank > best.card.rank ? entry : best ) );
		const points = this.trick.reduce( ( sum, entry ) => sum + cardPoints( entry.card ), 0 );
		this.taken[ top.player ] += points;
		this.lastTrick = { cards: this.trick, winner: top.player };
		this.trick = [];
		this.tricksPlayed++;
		this.leader = top.player;
		this.turn = top.player;
		const handOver = this.tricksPlayed === HAND_SIZE;
		if ( handOver ) {
			this.scoreTheHand();
		}
		return { winner: top.player, points, handOver };
	}

	scoreTheHand() {
		const added = scoreHand( this.taken );
		this.scores = this.scores.map( ( score, player ) => score + added[ player ] );
		this.history.push( { taken: [ ...this.taken ], added, moon: this.taken.indexOf( MOON ) } );
		this.phase = this.scores.some( ( score ) => score >= LIMIT ) ? 'over' : 'scored';
	}

	nextHand() {
		if ( this.phase !== 'scored' ) {
			throw new RangeError( 'The hand is not finished, or the game is over.' );
		}
		this.handNumber++;
		this.deal();
	}

	save() {
		return structuredClone( {
			hands: this.hands, trick: this.trick, lastTrick: this.lastTrick, leader: this.leader, turn: this.turn, phase: this.phase,
			tricksPlayed: this.tricksPlayed, heartsBroken: this.heartsBroken, taken: this.taken, scores: this.scores,
			history: this.history, handNumber: this.handNumber,
		} );
	}

	/** A game from save(), or null when the data is not a consistent game. */
	static restore( data, random = Math.random ) {
		if ( ! HeartsGame.isValidSave( data ) ) {
			return null;
		}
		const game = new HeartsGame( random );
		Object.assign( game, structuredClone( data ) );
		return game;
	}

	static isValidSave( data ) {
		const points = ( list ) => Array.isArray( list ) && list.length === PLAYERS && list.every( ( n ) => Number.isInteger( n ) && n >= 0 );
		if ( ! data || typeof data !== 'object' || ! PHASES.includes( data.phase ) || ! points( data.scores ) || ! points( data.taken )
			|| ! Number.isInteger( data.handNumber ) || data.handNumber < 0 || ! Number.isInteger( data.tricksPlayed )
			|| data.tricksPlayed < 0 || data.tricksPlayed > HAND_SIZE || typeof data.heartsBroken !== 'boolean'
			|| ! isSeat( data.leader ) || ! isSeat( data.turn ) || ! Array.isArray( data.history ) || data.history.length > 1000
			|| ! Array.isArray( data.hands ) || data.hands.length !== PLAYERS || ! data.hands.every( Array.isArray ) || ! Array.isArray( data.trick )
			|| data.trick.length >= PLAYERS || ! data.trick.every( ( entry ) => entry && isSeat( entry.player ) && isCard( entry.card ) ) ) {
			return false;
		}
		const all = [ ...data.hands.flat(), ...data.trick.map( ( entry ) => entry.card ) ];
		const unique = new Set( all.map( ( card ) => ( isCard( card ) ? `${ card.suit }-${ card.rank }` : '' ) ) );
		const remaining = HAND_SIZE - data.tricksPlayed;
		// Who has already played to the current trick holds one card fewer.
		const sizesFit = data.hands.every( ( hand, player ) => hand.length === remaining - ( data.trick.some( ( entry ) => entry.player === player ) ? 1 : 0 ) );
		return all.every( isCard ) && ! unique.has( '' ) && unique.size === all.length && sizesFit
			&& data.turn === ( data.leader + data.trick.length ) % PLAYERS;
	}
}
