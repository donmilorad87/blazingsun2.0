// The look of the roulette's bars (RouletteHud.js): the info bar with the coins, the bet, the history and the winning
// number, and the controls with the chips and the buttons. Shared by the roulette's own tables (roulette-3.js, in
// the game's shadow root) and the terminals of the Roulette Room (src/room/RoomGame.js, in the page). Whoever uses it
// sets --gold, --wood and --info-height on the bars' parent and places the bars.
export const HUD_STYLE = `
	.hud-message {
		align-self: center;
		margin: 0 8px;
		color: #ffd27a;
		font-size: 13px;
		font-weight: 600;
	}
	/* The bar above the table: coins and bet, the history, and the winning number as tall as the bar. */
	.hud-info {
		display: flex;
		align-items: stretch;
		gap: 24px;
		position: absolute;
		inset: 0 0 auto;
		height: var(--info-height);
		padding-left: 20px;
		border-bottom: 2px solid var(--gold);
		background: var(--wood);
		color: #fdf8e8;
	}
	.hud-stats {
		display: flex;
		align-items: center;
		gap: 24px;
		margin: 0;
	}
	.hud-stat {
		display: grid;
		gap: 2px;
	}
	.hud-label,
	.hud-stat-label {
		color: var(--gold);
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.hud-stat-value {
		margin: 0;
		font-size: 20px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.hud-history {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 12px;
		min-width: 0;
		overflow: hidden;
	}
	.hud-history-list {
		display: flex;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.hud-history-number {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border: 1px solid rgb(212 175 55 / 0.7);
		border-radius: 50%;
		font-size: 13px;
		font-weight: 700;
	}
	.hud-win {
		display: flex;
		align-items: stretch;
		border-left: 2px solid var(--gold);
	}
	.hud-win-text {
		display: grid;
		align-content: center;
		justify-items: end;
		gap: 4px;
		padding: 0 14px;
	}
	.hud-win-note {
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
	}
	.hud-win-number {
		display: grid;
		place-items: center;
		min-width: var(--info-height);
		padding: 0 10px;
		box-sizing: border-box;
		font-size: 36px;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
		background: #14240f;
	}
	[data-colour="red"] {
		background: #b3121f;
		color: #fff;
	}
	[data-colour="black"] {
		background: #111;
		color: #fff;
	}
	[data-colour="green"] {
		background: #0b7a2e;
		color: #fff;
	}

	/* The controls under the table, in one row: the chips, the multipliers, the game's buttons. */
	.hud-controls {
		display: flex;
		align-items: center;
		justify-content: safe center; /* never cut off its first item */
		flex-wrap: wrap;
		gap: 20px;
		position: absolute;
		inset: auto 0 0;
		min-height: 60px; /* more when it wraps: RouletteHud sets --controls-height to its height */
		box-sizing: border-box;
		padding: 6px 16px;
		border-top: 2px solid var(--gold);
		background: var(--wood);
	}
	.hud-group {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.hud-group + .hud-group {
		padding-left: 20px;
		border-left: 1px solid rgb(212 175 55 / 0.45);
	}
	.hud-chip {
		display: grid;
		place-items: center;
		width: 38px;
		height: 38px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: var(--chip);
		box-shadow: 0 2px 4px rgb(0 0 0 / 0.5);
		cursor: pointer;
		transition: transform 0.12s;
	}
	.hud-chip canvas {
		width: 100%;
		height: 100%;
		border-radius: 50%;
	}
	.hud-chip[aria-pressed="true"] {
		outline: 2px solid #ffd700;
		outline-offset: 2px;
		transform: translateY(-3px);
	}
	.hud-button {
		height: 34px;
		padding: 0 12px;
		border: 1px solid var(--gold);
		border-radius: 8px;
		background: linear-gradient(180deg, #4a2d15, #2a170a);
		color: #fdf8e8;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		white-space: nowrap;
		cursor: pointer;
	}
	.hud-multiplier {
		min-width: 38px;
		padding: 0 8px;
	}
	.hud-button[aria-pressed="true"] {
		background: var(--gold);
		color: #1a0d06;
	}
	.hud-spin {
		padding: 0 22px;
		border-color: #ffd700;
		background: linear-gradient(180deg, #f0cd64, #b8892a);
		color: #1a0d06;
		font-size: 14px;
	}
	.hud-chip:hover,
	.hud-button:hover:not(:disabled) {
		filter: brightness(1.15);
	}
	.hud-chip:focus-visible,
	.hud-button:focus-visible {
		outline: 2px solid #ffd700;
		outline-offset: 2px;
	}
	.hud-button:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.hud-chip-value {
		color: #111;
		font-size: 11px;
		font-weight: 800;
		text-shadow: 0 0 3px #fff, 0 0 3px #fff;
	}
`;

/** The colours of the chips by their worth, as the roulette's own tables paint them (roulette-script.html, getChipColor). */
export const CHIP_COLOURS = Object.freeze( { 1: '#e9f1f4', 2: '#7d7f84', 5: '#d3202a', 10: '#2fa6dc', 20: '#8ccf3f', 30: '#1f9a4a', 50: '#1e4fb4', 100: '#1b1b1d', 200: '#e66aa8', 500: '#7a4fb3' } );
export const chipColour = ( value ) => CHIP_COLOURS[ value ] ?? '#475569';
