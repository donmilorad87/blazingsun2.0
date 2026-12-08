import { SPADES, HEARTS, cardPoints } from './HeartsGame.js';

const QUEEN = 12;
const PASS_COUNT = 3;

const isQueen = ( card ) => card.suit === SPADES && card.rank === QUEEN;
const lowest = ( cards ) => cards.reduce( ( low, card ) => ( card.rank < low.rank ? card : low ) );
const highest = ( cards ) => cards.reduce( ( high, card ) => ( card.rank > high.rank ? card : high ) );
/** `cards` without the queen of spades, unless that would leave nothing. */
const withoutQueen = ( cards ) => {
	const rest = cards.filter( ( card ) => ! isQueen( card ) );
	return rest.length ? rest : cards;
};

/** How much a card is worth getting rid of before play: high spades first, then high hearts, then high cards. */
function passDanger( card ) {
	if ( card.suit === SPADES && card.rank >= QUEEN ) {
		return 100 + card.rank;
	}
	return card.suit === HEARTS && card.rank >= 10 ? 40 + card.rank : card.rank;
}

/**
 * A plain, sound computer player: it ducks, sheds danger when void and avoids points. It never shoots the moon on
 * purpose. Stateless; it only reads the game and always picks from game.legalMoves().
 */
export class HeartsBot {
	/** The three cards to pass from `hand`. */
	static choosePass( hand ) {
		if ( ! Array.isArray( hand ) || hand.length < PASS_COUNT ) {
			throw new RangeError( 'A pass needs a hand of at least three cards.' );
		}
		return [ ...hand ].sort( ( a, b ) => passDanger( b ) - passDanger( a ) ).slice( 0, PASS_COUNT );
	}

	/** The card `player` plays now. */
	static chooseCard( game, player ) {
		const legal = game.legalMoves( player );
		if ( legal.length === 0 ) {
			throw new RangeError( `Player ${ player } has nothing to play now.` );
		}
		if ( legal.length === 1 ) {
			return legal[ 0 ];
		}
		if ( game.trick.length === 0 ) {
			return HeartsBot.lead( legal );
		}
		const led = game.trick[ 0 ].card.suit;
		return legal[ 0 ].suit === led ? HeartsBot.follow( legal, game.trick ) : HeartsBot.discard( legal );
	}

	/** Leads low, away from hearts and from the high spades that would catch the queen. */
	static lead( legal ) {
		const calm = legal.filter( ( card ) => card.suit !== HEARTS && ! ( card.suit === SPADES && card.rank >= QUEEN ) );
		return lowest( calm.length ? calm : withoutQueen( legal ) );
	}

	/** Ducks under the winning card if it can; otherwise wins as cheaply, or (last to play) as expensively, as it can. */
	static follow( legal, trick ) {
		const led = trick[ 0 ].card.suit;
		const winning = Math.max( ...trick.filter( ( entry ) => entry.card.suit === led ).map( ( entry ) => entry.card.rank ) );
		const under = legal.filter( ( card ) => card.rank < winning );
		if ( under.length ) {
			return highest( under );
		}
		// Last to play takes the trick anyway, so it sheds its highest card (never the queen onto itself).
		return trick.length === 3 ? highest( withoutQueen( legal ) ) : lowest( withoutQueen( legal ) );
	}

	/** Void in the led suit: the queen of spades, then the highest heart, then the highest card. */
	static discard( legal ) {
		const queen = legal.find( isQueen );
		if ( queen ) {
			return queen;
		}
		const hearts = legal.filter( ( card ) => cardPoints( card ) > 0 );
		return highest( hearts.length ? hearts : legal );
	}
}
