// How the hall of roulettes keeps its pace on weak graphics: it reads how long the frames take, a window of a couple
// of seconds at a time, and when they stay slow it draws the hall with fewer pixels (the canvas is then stretched to
// its place), one step a window and never under half the size. It goes back up one step only after a long fast
// stretch; a step up that was too much makes the next try wait much longer, and after a few it stays where it is.
// The same windows feed the frame meter (?fps on the hall's page). Nothing is allocated here.

/** The canvas' size against its full size, from the sharpest down. */
export const SCALES = Object.freeze( [ 1, 0.85, 0.7, 0.6, 0.5 ] );

/**
 * slowMs: a window whose average frame is longer lowers the scale (60 pictures a second take 16.7 ms each).
 * fastMs: one whose average is shorter counts towards going back up; windowMs: how long a window is.
 * gapMs: longer than this is no frame (the tab was hidden): the window starts anew.
 * firstWaitMs: how long it must stay fast before a step up; a step up that failed multiplies it by waitGrows,
 * and after `tries` of those it stays. helped: at the lowest scale the average must be under this part of what it
 * was at full size, or the pixels are not what is slow (a browser saving energy draws 30 pictures a second
 * whatever their size) and the hall is drawn at full size again, for good.
 */
export const PACE = Object.freeze( { slowMs: 22, fastMs: 18, windowMs: 2000, gapMs: 1000, firstWaitMs: 20000, waitGrows: 4, tries: 3, helped: 0.85 } );

export class RoomPace {
	constructor() {
		this.step = 0; // which of SCALES
		this.held = false; // nothing changes any more
		this.averageMs = 0; // of the last whole window
		this.worstMs = 0;
		this.sumMs = 0; // the window being filled
		this.frames = 0;
		this.slowestMs = 0;
		this.fullMs = 0; // the average at full size when that was too slow
		this.calmMs = 0; // how long it has been fast at a lowered scale
		this.waitMs = PACE.firstWaitMs;
		this.triesLeft = PACE.tries;
		this.raised = false; // the last change was a step up, not yet proven
	}

	/** The part of its full size the canvas is drawn at. */
	get scale() {
		return SCALES[ this.step ];
	}

	/**
	 * One frame took this long.
	 *
	 * @param {number} ms since the frame before
	 * @return {boolean} whether a window closed: averageMs and worstMs are new, and the scale may be
	 */
	frame( ms ) {
		if ( ! ( ms > 0 ) || ms > PACE.gapMs ) {
			this.#open();
			return false;
		}
		this.sumMs += ms;
		this.frames++;
		this.slowestMs = Math.max( this.slowestMs, ms );
		if ( this.sumMs < PACE.windowMs ) {
			return false;
		}
		const spentMs = this.sumMs;
		this.averageMs = spentMs / this.frames;
		this.worstMs = this.slowestMs;
		this.#open();
		if ( ! this.held ) {
			this.#judge( spentMs );
		}
		return true;
	}

	/**
	 * Draws at this scale (one of SCALES) for good, however slow the frames: the meter's ?scale=, to measure a size.
	 *
	 * @return {boolean} whether it is one of SCALES (otherwise nothing changes)
	 */
	pin( scale ) {
		const step = SCALES.indexOf( scale );
		if ( step < 0 ) {
			return false;
		}
		this.step = step;
		this.held = true;
		return true;
	}

	#open() {
		this.sumMs = 0;
		this.frames = 0;
		this.slowestMs = 0;
	}

	#judge( spentMs ) {
		if ( this.averageMs > PACE.slowMs ) {
			this.#lower();
			return;
		}
		this.raised = false; // a step up held for a window: it was right
		if ( this.averageMs > PACE.fastMs || this.step === 0 ) {
			this.calmMs = 0;
			return;
		}
		this.calmMs += spentMs;
		if ( this.calmMs >= this.waitMs && this.triesLeft > 0 ) {
			this.calmMs = 0;
			this.step--;
			this.raised = true;
		}
	}

	#lower() {
		this.calmMs = 0;
		if ( this.raised ) {
			this.raised = false;
			this.triesLeft--;
			this.waitMs *= PACE.waitGrows;
		}
		if ( this.step === 0 ) {
			this.fullMs = this.averageMs;
		}
		if ( this.step < SCALES.length - 1 ) {
			this.step++;
		} else if ( this.averageMs > this.fullMs * PACE.helped ) {
			this.step = 0;
			this.held = true;
		}
	}
}
