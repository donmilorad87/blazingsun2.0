/* eslint-disable no-unused-vars, no-case-declarations -- the scene's code is kept as it was written */
// The second version of the winter scene from the header of a site I worked on: the same sky and snow, rebuilt as
// classes (Star, Snowflake, SnowEngine), with a gear button on the canvas that opens a panel of every parameter of
// the scene; changes are kept in localStorage. The code is kept as it was written there; new are the start (the canvas is
// given, the theme is this site's), the stop, the count of snowflakes (see updateSnowflakeCount), and the renderer:
// the frame is drawn with WebGL (src/snow/SnowGL.js). The sky is painted by the code below on a canvas that is not
// shown and used as a texture; the stars and the snowflakes are drawn by the graphics card every frame. Without
// WebGL the scene draws on the 2D canvas as it did.

import { SnowGL } from './SnowGL.js';

/**
 * Starts the scene on `canvas`, which fills its parent element.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {number} bottomInset height in px at the bottom of the scene that something covers (the site's footer)
 * @return {() => void} stops the animation and removes its button, panel and listeners
 */
export function startSnow( canvas, bottomInset = 0 ) {
	// New here: the opening of the scene, in ms from its start. The stars come out one by one; while the last of them
	// are still appearing the moon (or, in the light theme, where there are no stars, the sun) glides in from the top,
	// and at the same moment the snow starts and thickens to its full count. Skipped where less motion is asked for, and without WebGL.
	const INTRO = { starsSpread: 1200, starFade: 400, bodyStart: 700, bodyDrop: 900, snowRamp: 6000 };
	// A glide: quick at first, slowing into its place, with no bounce; 0 to 1.
	const glide = (t) => 1 - (1 - t) ** 3;
	// ==================== STAR CLASS ====================
	class Star {
		constructor(x, y, size, brightness, color, engine) {
			this.engine = engine;
			this.x = x;
			this.y = y;
			this.size = size;
			this.baseBrightness = brightness;
			this.color = color || 'white';
			const p_blinkPhase = this.engine.getSnowParam('starBlinkPhase', 0, Math.PI * 2);
			const p_blinkSpeed = this.engine.getSnowParam('starBlinkSpeed', 0.02, 0.05);
			this.blinkPhase = this.engine.randomRange(p_blinkPhase[0], p_blinkPhase[1]);
			this.blinkSpeed = this.engine.randomRange(p_blinkSpeed[0], p_blinkSpeed[1]);
			this.minOpacity = brightness * 0.6;
			this.maxOpacity = brightness;
			this.currentOpacity = brightness;
		}

		update() {
			this.blinkPhase += this.blinkSpeed;
			this.currentOpacity = this.minOpacity +
				(this.maxOpacity - this.minOpacity) *
				(Math.sin(this.blinkPhase) * 0.5 + 0.5);
		}

		draw(ctx) {
			ctx.globalAlpha = this.currentOpacity;
			if (this.size > 1.0) {
				ctx.fillStyle = `rgba(255, 255, 255, ${this.currentOpacity * 0.25})`;
				ctx.beginPath();
				ctx.arc(this.x, this.y, this.size * 1.8, 0, Math.PI * 2);
				ctx.fill();
			}
			if (this.color === 'red') {
				ctx.fillStyle = `rgba(255, 140, 0, ${this.currentOpacity})`;
			} else {
				ctx.fillStyle = `rgba(255, 255, 255, ${this.currentOpacity})`;
			}
			ctx.beginPath();
			ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
			ctx.fill();
		}
	}

	// ==================== SNOWFLAKE CLASS ====================
	class Snowflake {
		constructor(engine, initialSpread = false, index = 0, totalCount = 0) {
			this.engine = engine;
			this.piled = false;
			this.reset(initialSpread, index, totalCount);
		}

		reset(initialSpread = false, index = 0, totalCount = 0) {
			this.front = Math.random() < 0.5; // new here: in front of what hangs in the snowfall, or behind it
			const W = this.engine.W;
			const H = this.engine.H;

			if (initialSpread && totalCount > 0) {
				const cols = Math.ceil(Math.sqrt(totalCount));
				const rows = Math.ceil(totalCount / cols);
				const colIndex = index % cols;
				const rowIndex = Math.floor(index / cols);
				const cellWidth = W / cols;
				const cellHeight = H / rows;
				const normalizedRow = rows > 1 ? rowIndex / (rows - 1) : 0;
				const baseY = normalizedRow * H;
				const baseX = (colIndex + 0.5) * cellWidth;

				this.x = baseX + this.engine.randomRange(-cellWidth * 0.9, cellWidth * 0.9);
				this.y = baseY + this.engine.randomRange(-cellHeight * 0.5, cellHeight * 0.5);

				if (Math.random() < 0.15) {
					this.x = this.engine.randomRange(0, W);
					this.y = this.engine.randomRange(0, H);
				}

				this.x = Math.max(0, Math.min(W, this.x));
				this.y = Math.max(0, Math.min(H, this.y));
			} else {
				this.x = this.engine.randomRange(0, W);
				this.y = this.engine.randomRange(-50, 0);
			}
			// New here: the snow falls over a field twice as wide as the canvas (half a canvas more on each side),
			// so when the wind pushes it sideways, snowflakes drift in from beyond the edge and no gap opens there.
			this.x = this.x * 2 - W / 2;

			const p_speed = this.engine.getSnowParam('speed', 1, 2);
			const p_opacity = this.engine.getSnowParam('opacity', 0.6, 0.99);
			const p_drift = this.engine.getSnowParam('drift', -0.1, 0.1);
			const p_wobbleY = this.engine.getSnowParam('wobbleY', 0, Math.PI * 2);
			const p_wobbleYSpeed = this.engine.getSnowParam('wobbleYSpeed', 0.015, 0.04);
			const p_wobbleYMax = this.engine.getSnowParam('wobbleYMax', 0.3, 0.6);
			const p_wobbleX = this.engine.getSnowParam('wobbleX', 0, Math.PI * 2);
			const p_wobbleXSpeed = this.engine.getSnowParam('wobbleXSpeed', 0.012, 0.035);
			const p_wobbleXMax = this.engine.getSnowParam('wobbleXMax', 0.25, 0.5);
			const p_swayAngle = this.engine.getSnowParam('swayAngle', 0, Math.PI * 2);
			const p_swaySpeed = this.engine.getSnowParam('swaySpeed', 0.22, 0.44);
			const p_swayAmount = this.engine.getSnowParam('swayAmount', 0.22, 0.44);
			const p_swayAngle2 = this.engine.getSnowParam('swayAngle2', 0, Math.PI * 5);
			const p_swaySpeed2 = this.engine.getSnowParam('swaySpeed2', 0.1, 0.4);
			const p_swayAmount2 = this.engine.getSnowParam('swayAmount2', 0.48, 0.62);
			const p_rotation = this.engine.getSnowParam('rotation', 0, Math.PI * 4);
			const p_rotationSpeed = this.engine.getSnowParam('rotationSpeed', -0.01, 0.01);
			const p_rotationX = this.engine.getSnowParam('rotationX', 0, Math.PI * 4);
			const p_rotationXSpeed = this.engine.getSnowParam('rotationXSpeed', -0.008, 0.008);
			const p_rotationY = this.engine.getSnowParam('rotationY', 0, Math.PI * 2);
			const p_rotationYSpeed = this.engine.getSnowParam('rotationYSpeed', -0.008, 0.008);
			const p_velocityX = this.engine.getSnowParam('velocityX', 11, 22);
			const p_airResistance = this.engine.getSnowParam('airResistance', 0.98, 0.995);
			const p_turbulence = this.engine.getSnowParam('turbulence', 44, 55);

			this.design = Math.floor(Math.random() * this.engine.designs);
			this.sizeIndex = Math.floor(Math.random() * this.engine.sizes.length);
			this.speed = this.engine.randomRange(p_speed[0], p_speed[1]);
			this.opacity = this.engine.randomRange(p_opacity[0], p_opacity[1]);
			this.drift = this.engine.randomRange(p_drift[0], p_drift[1]);

			this.wobbleY = this.engine.randomRange(p_wobbleY[0], p_wobbleY[1]);
			this.wobbleYSpeed = this.engine.randomRange(p_wobbleYSpeed[0], p_wobbleYSpeed[1]);
			this.wobbleYMax = this.engine.randomRange(p_wobbleYMax[0], p_wobbleYMax[1]);
			this.wobbleYDir = Math.random() > 0.5 ? 1 : -1;

			this.wobbleX = this.engine.randomRange(p_wobbleX[0], p_wobbleX[1]);
			this.wobbleXSpeed = this.engine.randomRange(p_wobbleXSpeed[0], p_wobbleXSpeed[1]);
			this.wobbleXMax = this.engine.randomRange(p_wobbleXMax[0], p_wobbleXMax[1]);
			this.wobbleXDir = Math.random() > 0.5 ? 1 : -1;

			this.swayAngle = this.engine.randomRange(p_swayAngle[0], p_swayAngle[1]);
			this.swaySpeed = this.engine.randomRange(p_swaySpeed[0], p_swaySpeed[1]);
			this.swayAmount = this.engine.randomRange(p_swayAmount[0], p_swayAmount[1]);

			this.swayAngle2 = this.engine.randomRange(p_swayAngle2[0], p_swayAngle2[1]);
			this.swaySpeed2 = this.engine.randomRange(p_swaySpeed2[0], p_swaySpeed2[1]);
			this.swayAmount2 = this.engine.randomRange(p_swayAmount2[0], p_swayAmount2[1]);

			this.rotation = this.engine.randomRange(p_rotation[0], p_rotation[1]);
			this.rotationSpeed = this.engine.randomRange(p_rotationSpeed[0], p_rotationSpeed[1]);
			this.rotationX = this.engine.randomRange(p_rotationX[0], p_rotationX[1]);
			this.rotationXSpeed = this.engine.randomRange(p_rotationXSpeed[0], p_rotationXSpeed[1]);
			this.rotationY = this.engine.randomRange(p_rotationY[0], p_rotationY[1]);
			this.rotationYSpeed = this.engine.randomRange(p_rotationYSpeed[0], p_rotationYSpeed[1]);

			this.velocityX = this.engine.randomRange(p_velocityX[0], p_velocityX[1]);
			this.velocityY = this.speed;
			this.airResistance = this.engine.randomRange(p_airResistance[0], p_airResistance[1]);
			this.turbulence = this.engine.randomRange(p_turbulence[0], p_turbulence[1]);

			this.piled = false;
		}

		update(wind) {
			if (this.piled) return;

			this.y += this.speed;

			const snowflakeSize = this.engine.sizes[this.sizeIndex] || 10;

			this.swayAngle += this.swaySpeed;
			this.swayAngle2 += this.swaySpeed2;
			const primarySwing = Math.sin(this.swayAngle) * this.swayAmount;
			const secondarySwing = Math.sin(this.swayAngle2) * this.swayAmount2;
			this.x += this.drift + primarySwing + secondarySwing;

			const windCoef = 0.01 + (this.y / this.engine.H) * 0.04;
			this.x += wind * windCoef;

			this.wobbleY += this.wobbleYSpeed * this.wobbleYDir;
			this.wobbleX += this.wobbleXSpeed * this.wobbleXDir;
			this.rotation += this.rotationSpeed;
			this.rotationX += this.rotationXSpeed;
			this.rotationY += this.rotationYSpeed;

			const canvasBottom = this.engine.getCanvasBottom();

			if (this.y + snowflakeSize / 2 >= canvasBottom) {
				this.gone = true; // new here: it left the canvas; the engine takes it off the count
			}

			// Around the field, which is half a canvas wider on each side (see reset).
			const margin = this.engine.W / 2;
			if (this.x < -margin - 100) this.x = this.engine.W + margin + 50;
			else if (this.x > this.engine.W + margin + 100) this.x = -margin - 50;
		}

		draw() {
			const ctx = this.engine.ctx;
			const cached = this.engine.snowflakeCache[this.design][this.sizeIndex];

			const rotateY = Math.sin(this.rotationY);
			const scaleX = Math.abs(Math.cos(this.rotationY)) * this.wobbleYMax + (1 - this.wobbleYMax);
			const rotateX = Math.sin(this.rotationX);
			const scaleY = Math.abs(Math.cos(this.rotationX)) * this.wobbleXMax + (1 - this.wobbleXMax);
			const wobbleScaleX = Math.abs(Math.cos(this.wobbleY)) * 0.2 + 0.8;
			const wobbleScaleY = Math.abs(Math.cos(this.wobbleX)) * 0.2 + 0.8;
			const finalScaleX = scaleX * wobbleScaleX;
			const finalScaleY = scaleY * wobbleScaleY;
			const perspective = 1 + Math.sin(this.rotationX) * 0.1;

			if (this.engine.gl) {
				this.engine.gl.flake(this.design, this.sizeIndex, this.x, this.y, this.rotation, finalScaleX, finalScaleY * perspective, this.opacity);
				return;
			}

			ctx.save();
			ctx.globalAlpha = this.opacity;
			ctx.translate(this.x, this.y);
			ctx.rotate(this.rotation);
			ctx.scale(finalScaleX, finalScaleY * perspective);
			ctx.drawImage(cached, -cached.width / 2, -cached.height / 2);
			ctx.restore();
		}
	}

	// ==================== PARAMETER DASHBOARD CLASS ====================
	class ParameterDashboard {
		constructor(engine) {
			this.engine = engine;
			this.originalDefaults = {
				// New here: the disco ball (src/snow/DiscoBall.js) and the record player (src/snow/SnowSound.js).
				discoVisible: true,
				discoSize: [1, 1],
				discoMirrorRows: [42, 42],
				discoTurnSpeed: [0.7, 0.7],
				discoDropSeconds: [2.6, 2.6],
				discoChainLength: [1, 1],
				discoPartyLights: true,
				discoGlow: [1, 1],
				discoBeams: [1, 1],
				discoSpots: [1, 1],
				discoLean: [10, 10],
				discoLeanLimit: [13, 13],
				discoSpring: [9, 9],
				discoDamping: [2.4, 2.4],
				discoChainBelly: [6, 6],
				discoLightColor1: ['#ff40a6', '#ff40a6'],
				discoLightColor2: ['#40e6ff', '#40e6ff'],
				discoLightColor3: ['#ffd94d', '#ffd94d'],
				discoMirrorColor: ['#333847', '#333847'],
				discoGapColor: ['#0d0f14', '#0d0f14'],
				discoGlowColor: ['#cce0ff', '#cce0ff'],
				discoChainColor: ['#bdc4d9', '#bdc4d9'],
				discoAnchorColor: ['#ccd4e8', '#ccd4e8'],
				gramophoneSizeOff: [220, 220],
				gramophoneSizeOn: [408, 408],
				gramophoneVolume: [80, 80],
				gramophoneSecondsPerTurn: [1.8, 1.8],
				gramophoneScratchVolume: [1, 1],
				gramophoneDraggable: true,
				gramophoneWoodColor1: ['#c58a4c', '#c58a4c'],
				gramophoneWoodColor2: ['#a5682f', '#a5682f'],
				gramophoneWoodColor3: ['#7c4a20', '#7c4a20'],
				gramophoneWoodEdgeColor: ['#55300f', '#55300f'],
				gramophoneWoodLinesColor: ['#6b3d17', '#6b3d17'],
				gramophoneRecordColor: ['#111318', '#111318'],
				gramophoneRecordLinesColor: ['#2c2f38', '#2c2f38'],
				gramophoneRecordShineColor: ['#ffffff', '#ffffff'],
				gramophoneStickerColor1: ['#ff3ea5', '#ff3ea5'],
				gramophoneStickerColor2: ['#ffb02e', '#ffb02e'],
				gramophoneStickerLinesColor: ['#ffffff', '#ffffff'],
				gramophoneArmColor: ['#c3c8d4', '#c3c8d4'],
				gramophoneNeedleHeadColor: ['#ffb02e', '#ffb02e'],
				gramophonePowerOnColor: ['#ff6a3d', '#ff6a3d'],
				gramophonePowerOffColor: ['#2a2d35', '#2a2d35'],
				gramophoneSpinKnobColor: ['#2a2d35', '#2a2d35'],
				gramophoneSpinOnColor: ['#1fc04a', '#1fc04a'],
				gramophoneSpinOffColor: ['#e02020', '#e02020'],
				gramophoneVolumeBarColor: ['#ffb02e', '#ffb02e'],
				gramophoneVolumeSlotColor: ['#1c1208', '#1c1208'],
				gramophoneVolumeHandleColor: ['#9aa0ad', '#9aa0ad'],
				snowflakeCount: [50, 100], // new here: the fewest and the most snowflakes on the canvas at once
				speed: [1, 2],
				opacity: [0.6, 0.99],
				drift: [-0.1, 0.1],
				velocityX: [11, 22],
				airResistance: [0.98, 0.995],
				turbulence: [44, 55],
				wobbleY: [0, Math.PI * 2],
				wobbleYSpeed: [0.015, 0.04],
				wobbleYMax: [0.3, 0.6],
				wobbleX: [0, Math.PI * 2],
				wobbleXSpeed: [0.012, 0.035],
				wobbleXMax: [0.25, 0.5],
				swayAngle: [0, Math.PI * 2],
				swaySpeed: [0.22, 0.44],
				swayAmount: [0.22, 0.44],
				swayAngle2: [0, Math.PI * 5],
				swaySpeed2: [0.1, 0.4],
				swayAmount2: [0.48, 0.62],
				rotation: [0, Math.PI * 4],
				rotationSpeed: [-0.01, 0.01],
				rotationX: [0, Math.PI * 4],
				rotationXSpeed: [-0.008, 0.008],
				rotationY: [0, Math.PI * 2],
				rotationYSpeed: [-0.008, 0.008],
				totalStars: [2500, 2500],
				starAnimationEnabled: false,
				starBlinkPhase: [0, Math.PI * 2],
				starBlinkSpeed: [0.02, 0.05],
				starSize: [0.4, 0.8],
				starBrightness: [0.5, 0.8],
				sunVisible: true,
				sunPosX: [0, 0],
				sunPosY: [0, 0],
				sunRadius: [40, 40],
				sunCapVisible: true,
				sunGlassesVisible: true,
				sunGlowCoefficient: [1.0, 1.0],
				sunGlowInnerR: [1.0, 1.0],
				sunGlowOuterR: [1.0, 1.0],
				sunGlowAlpha: [1.0, 1.0],
				sunGlowColor1: ['#fffffe', '#fffffe'],
				sunGlowColor2: ['#fffcf5', '#fffcf5'],
				sunGlowColor3: ['#fff8e1', '#fff8e1'],
				sunHatColor1: ['#cc1111', '#cc1111'],
				sunHatColor2: ['#aa1515', '#aa1515'],
				sunHatPosX: [0, 0],
				sunHatPosY: [0.7, 0.7],
				sunHatTasselSparkle: true,
				sunHatTasselSparkleIntensity: [2, 1],
				sunHatTasselSparkleSpeed: [1, 1],
				sunGlassPosX: [0, 0],
				sunGlassPosY: [0, 0],
				sunGlassRadiusMult: [0.42, 0.42],
				sunGlassYMult: [0.18, 0.18],
				sunGlassSpacingMult: [0.45, 0.45],
				sunGlassSegments: [22, 22],
				sunGlassInnerMult: [0.75, 0.75],
				sunGlassGoldRingMult: [0.5, 0.5],
				sunGlassLensMult: [0.7, 0.7],
				sunGlassShadowX: [3, 3],
				sunGlassShadowY: [3, 3],
				sunGlassTempleWidthMult: [0.07, 0.07],
				sunGlassTempleLeftStartX: [0.6, 0.6],
				sunGlassTempleLeftStartY: [0, 0],
				sunGlassTempleLeftEndX: [0.98, 0.98],
				sunGlassTempleLeftEndY: [0.12, 0.12],
				sunGlassTempleRightStartX: [0.6, 0.6],
				sunGlassTempleRightStartY: [0, 0],
				sunGlassTempleRightEndX: [0.98, 0.98],
				sunGlassTempleRightEndY: [0.12, 0.12],
				sunGlassBridgeWidthMult: [0.09, 0.09],
				sunGlassTempleLeftStartXMult: [0.6, 0.6],
				sunGlassTempleLeftStartYMult: [0, 0],
				sunGlassTempleLeftEndXMult: [0.98, 0.98],
				sunGlassTempleLeftEndYMult: [0.12, 0.12],
				sunGlassTempleRightStartXMult: [0.6, 0.6],
				sunGlassTempleRightStartYMult: [0, 0],
				sunGlassTempleRightEndXMult: [0.98, 0.98],
				sunGlassTempleRightEndYMult: [0.12, 0.12],
				sunGlassLeftColor1: ['#cc0000', '#cc0000'],
				sunGlassLeftColor2: ['#8b0000', '#8b0000'],
				sunGlassRightColor1: ['#006400', '#006400'],
				sunGlassRightColor2: ['#003300', '#003300'],
				moonVisible: true,
				moonPosX: [0, 0],
				moonPosY: [0, 0],
				moonRadius: [40, 40],
				moonCapVisible: true,
				moonHatPosX: [0, 0],
				moonHatPosY: [0.7, 0.7],
				moonGlassesVisible: true,
				moonGlowColor: ['#ffffff', '#ffffff'],
				moonGlowIntensity: [0.3, 0.3],
				moonGlowInnerRadiusMult: [1.5, 1.5],
				moonCratersColor: ['#c8c8c8', '#c8c8c8'],
				moonCratersOpacity: [0.7, 0.7],
				moonHatColor1: ['#cc1111', '#cc1111'],
				moonHatColor2: ['#aa1515', '#aa1515'],
				moonHatTasselSparkle: true,
				moonHatTasselSparkleIntensity: [2, 1],
				moonHatTasselSparkleSpeed: [1, 1],
				moonGlassRadiusMult: [0.42, 0.42],
				moonGlassPosX: [0, 0],
				moonGlassPosY: [0, 0],
				moonGlassYMult: [0.18, 0.18],
				moonGlassSpacingMult: [0.45, 0.45],
				moonGlassSegments: [22, 22],
				moonGlassInnerMult: [0.75, 0.75],
				moonGlassGoldRingMult: [0.5, 0.5],
				moonGlassLensMult: [0.7, 0.7],
				moonGlassShadowX: [4, 4],
				moonGlassShadowY: [4, 4],
				moonGlassBridgeWidthMult: [0.09, 0.09],
				moonGlassTempleWidthMult: [0.07, 0.07],
				moonGlassTempleLeftStartX: [0.6, 0.6],
				moonGlassTempleLeftStartY: [0, 0],
				moonGlassTempleLeftEndX: [0.98, 0.98],
				moonGlassTempleLeftEndY: [0.12, 0.12],
				moonGlassTempleRightStartX: [0.6, 0.6],
				moonGlassTempleRightStartY: [0, 0],
				moonGlassTempleRightEndX: [0.98, 0.98],
				moonGlassTempleRightEndY: [0.12, 0.12],
				moonGlassLeftColor1: ['#cc0000', '#cc0000'],
				moonGlassLeftColor2: ['#8b0000', '#8b0000'],
				moonGlassRightColor1: ['#006400', '#006400'],
				moonGlassRightColor2: ['#003300', '#003300'],
				snowflakeSize1: [5.32, 5.32],
				snowflakeSize2: [7.99, 7.99],
				snowflakeSize3: [10.65, 10.65],
				snowflakeSize4: [13.31, 13.31],
				snowflakeSize5: [15.97, 15.97],
				windStrength: [0.3, 0.8],
				windDuration: [3000, 6000],
				windInterval: [5000, 10000],
				breezeSpeed: [0.003, 0.003],
				breezeStrength: [0.25, 0.25],
			};

			this.groups = {
				'❄️ Snowflake': {
					isParent: true,
					children: {
						'📊 Count': ['snowflakeCount'],
						'📐 Sizes': ['snowflakeSize1', 'snowflakeSize2', 'snowflakeSize3', 'snowflakeSize4', 'snowflakeSize5'],
						'⚡ Physics': ['speed', 'opacity', 'drift', 'velocityX', 'airResistance', 'turbulence'],
						'💨 Wind & Breeze': ['windStrength', 'windDuration', 'windInterval', 'breezeSpeed', 'breezeStrength'],
						'↔️ Wobble Y-Axis': ['wobbleY', 'wobbleYSpeed', 'wobbleYMax'],
						'↕️ Wobble X-Axis': ['wobbleX', 'wobbleXSpeed', 'wobbleXMax'],
						'🌊 Primary Sway': ['swayAngle', 'swaySpeed', 'swayAmount'],
						'🌊 Secondary Sway': ['swayAngle2', 'swaySpeed2', 'swayAmount2'],
						'🔄 Rotation': ['rotation', 'rotationSpeed', 'rotationX', 'rotationXSpeed', 'rotationY', 'rotationYSpeed']
					}
				},
				'⭐ Stars': {
					isParent: false,
					keys: ['totalStars', 'starAnimationEnabled', 'starBlinkPhase', 'starBlinkSpeed', 'starSize', 'starBrightness']
				},
				'☀️ Sun': {
					isParent: true,
					children: {
						'📍 Position': ['sunVisible', 'sunPosX', 'sunPosY', 'sunRadius'],
						'✨ Glow': ['sunGlowCoefficient', 'sunGlowInnerR', 'sunGlowOuterR', 'sunGlowAlpha', 'sunGlowColor1', 'sunGlowColor2', 'sunGlowColor3'],
						'🎅 Hat': ['sunCapVisible', 'sunHatPosX', 'sunHatPosY', 'sunHatColor1', 'sunHatColor2', 'sunHatTasselSparkle', 'sunHatTasselSparkleIntensity', 'sunHatTasselSparkleSpeed'],
						'🕶️ Glasses': ['sunGlassesVisible', 'sunGlassPosX', 'sunGlassPosY', 'sunGlassRadiusMult', 'sunGlassYMult', 'sunGlassSpacingMult', 'sunGlassSegments', 'sunGlassInnerMult', 'sunGlassGoldRingMult', 'sunGlassLensMult', 'sunGlassShadowX', 'sunGlassShadowY', 'sunGlassBridgeWidthMult', 'sunGlassTempleWidthMult', 'sunGlassTempleWidthMult', 'sunGlassTempleLeftStartX', 'sunGlassTempleLeftStartY', 'sunGlassTempleLeftEndX', 'sunGlassTempleLeftEndY', 'sunGlassTempleRightStartX', 'sunGlassTempleRightStartY', 'sunGlassTempleRightEndX', 'sunGlassTempleRightEndY', 'sunGlassLeftColor1', 'sunGlassLeftColor2', 'sunGlassRightColor1', 'sunGlassRightColor2']
					}
				},
				'🌙 Moon': {
					isParent: true,
					children: {
						'📍 Position': ['moonVisible', 'moonPosX', 'moonPosY', 'moonRadius'],
						'✨ Glow': ['moonGlowColor', 'moonGlowIntensity', 'moonGlowInnerRadiusMult', 'moonCratersColor', 'moonCratersOpacity'],
						'🎅 Hat': ['moonCapVisible', 'moonHatPosX', 'moonHatPosY', 'moonHatColor1', 'moonHatColor2', 'moonHatTasselSparkle', 'moonHatTasselSparkleIntensity', 'moonHatTasselSparkleSpeed'],
						'🕶️ Glasses': ['moonGlassesVisible', 'moonGlassPosX', 'moonGlassPosY', 'moonGlassRadiusMult', 'moonGlassYMult', 'moonGlassSpacingMult', 'moonGlassSegments', 'moonGlassInnerMult', 'moonGlassGoldRingMult', 'moonGlassLensMult', 'moonGlassShadowX', 'moonGlassShadowY', 'moonGlassBridgeWidthMult', 'moonGlassTempleWidthMult', 'moonGlassTempleWidthMult', 'moonGlassTempleLeftStartX', 'moonGlassTempleLeftStartY', 'moonGlassTempleLeftEndX', 'moonGlassTempleLeftEndY', 'moonGlassTempleRightStartX', 'moonGlassTempleRightStartY', 'moonGlassTempleRightEndX', 'moonGlassTempleRightEndY', 'moonGlassLeftColor1', 'moonGlassLeftColor2', 'moonGlassRightColor1', 'moonGlassRightColor2']
					}
				},
				'🪩 Disco Ball': {
					isParent: true,
					children: {
						'🔮 Ball': ['discoVisible', 'discoSize', 'discoMirrorRows', 'discoTurnSpeed', 'discoDropSeconds'],
						'💡 Light': ['discoPartyLights', 'discoGlow', 'discoBeams', 'discoSpots'],
						'🎨 Colours': ['discoLightColor1', 'discoLightColor2', 'discoLightColor3', 'discoMirrorColor', 'discoGapColor', 'discoGlowColor', 'discoChainColor', 'discoAnchorColor'],
						'⛓️ Chain & Swing': ['discoChainLength', 'discoChainBelly', 'discoLean', 'discoLeanLimit', 'discoSpring', 'discoDamping']
					}
				},
				'🎵 Gramophone': {
					isParent: true,
					children: {
						'🎚️ Player': ['gramophoneSizeOff', 'gramophoneSizeOn', 'gramophoneVolume', 'gramophoneSecondsPerTurn', 'gramophoneScratchVolume', 'gramophoneDraggable'],
						'🪵 Wood': ['gramophoneWoodColor1', 'gramophoneWoodColor2', 'gramophoneWoodColor3', 'gramophoneWoodEdgeColor', 'gramophoneWoodLinesColor'],
						'💿 Record': ['gramophoneRecordColor', 'gramophoneRecordLinesColor', 'gramophoneRecordShineColor', 'gramophoneStickerColor1', 'gramophoneStickerColor2', 'gramophoneStickerLinesColor'],
						'🎯 Arm & Needle': ['gramophoneArmColor', 'gramophoneNeedleHeadColor'],
						'🔘 Switches': ['gramophonePowerOnColor', 'gramophonePowerOffColor', 'gramophoneSpinKnobColor', 'gramophoneSpinOnColor', 'gramophoneSpinOffColor'],
						'🔊 Volume': ['gramophoneVolumeBarColor', 'gramophoneVolumeSlotColor', 'gramophoneVolumeHandleColor']
					}
				}
			};

			this.snowflakeCountKeys = ['snowflakeCount'];
			this.starCountKeys = ['totalStars'];
			this.starBlinkKeys = ['starBlinkPhase', 'starBlinkSpeed'];
			this.starAppearanceKeys = ['starSize', 'starBrightness'];
			this.visibilityKeys = ['sunVisible', 'moonVisible', 'starAnimationEnabled', 'sunCapVisible', 'sunGlassesVisible', 'moonCapVisible', 'moonGlassesVisible', 'sunHatTasselSparkle', 'moonHatTasselSparkle', 'discoVisible', 'discoPartyLights', 'gramophoneDraggable'];
			this.colorKeys = [
				'moonGlassLeftColor1', 'moonGlassLeftColor2', 'moonGlassRightColor1', 'moonGlassRightColor2',
				'sunGlassLeftColor1', 'sunGlassLeftColor2', 'sunGlassRightColor1', 'sunGlassRightColor2',
				'moonGlowColor', 'moonCratersColor', 'moonHatColor1', 'moonHatColor2',
				'sunGlowColor1', 'sunGlowColor2', 'sunGlowColor3', 'sunHatColor1', 'sunHatColor2',
				'discoLightColor1', 'discoLightColor2', 'discoLightColor3', 'discoMirrorColor', 'discoGapColor', 'discoGlowColor', 'discoChainColor', 'discoAnchorColor',
				'gramophoneWoodColor1', 'gramophoneWoodColor2', 'gramophoneWoodColor3', 'gramophoneWoodEdgeColor', 'gramophoneWoodLinesColor', 'gramophoneRecordColor', 'gramophoneRecordLinesColor', 'gramophoneRecordShineColor', 'gramophoneStickerColor1', 'gramophoneStickerColor2', 'gramophoneStickerLinesColor', 'gramophoneArmColor', 'gramophoneNeedleHeadColor', 'gramophonePowerOnColor', 'gramophonePowerOffColor', 'gramophoneSpinKnobColor', 'gramophoneSpinOnColor', 'gramophoneSpinOffColor', 'gramophoneVolumeBarColor', 'gramophoneVolumeSlotColor', 'gramophoneVolumeHandleColor'
			];
			this.singleValueKeys = [
				'sunGlassTempleLeftStartX', 'sunGlassTempleLeftStartY', 'sunGlassTempleLeftEndX', 'sunGlassTempleLeftEndY',
				'sunGlassTempleRightStartX', 'sunGlassTempleRightStartY', 'sunGlassTempleRightEndX', 'sunGlassTempleRightEndY',
				'moonGlassTempleLeftStartX', 'moonGlassTempleLeftStartY', 'moonGlassTempleLeftEndX', 'moonGlassTempleLeftEndY',
				'moonGlassTempleRightStartX', 'moonGlassTempleRightStartY', 'moonGlassTempleRightEndX', 'moonGlassTempleRightEndY',
				'sunGlassPosX', 'sunGlassPosY', 'moonGlassPosX', 'moonGlassPosY',
				'sunHatPosX', 'sunHatPosY', 'moonHatPosX', 'moonHatPosY',
				'sunPosX', 'sunPosY', 'sunRadius', 'moonPosX', 'moonPosY', 'moonRadius',
				'sunGlowCoefficient', 'sunGlowInnerR', 'sunGlowOuterR', 'sunGlowAlpha',
				'moonGlowIntensity', 'moonGlowInnerRadiusMult', 'moonCratersOpacity',
				'sunHatTasselSparkleIntensity', 'sunHatTasselSparkleSpeed',
				'moonHatTasselSparkleIntensity', 'moonHatTasselSparkleSpeed',
				'moonGlassRadiusMult', 'moonGlassYMult', 'moonGlassSpacingMult', 'moonGlassSegments',
				'moonGlassInnerMult', 'moonGlassGoldRingMult', 'moonGlassLensMult',
				'moonGlassShadowX', 'moonGlassShadowY', 'moonGlassBridgeWidthMult', 'moonGlassTempleWidthMult',
				'sunGlassRadiusMult', 'sunGlassYMult', 'sunGlassSpacingMult', 'sunGlassSegments',
				'sunGlassInnerMult', 'sunGlassGoldRingMult', 'sunGlassLensMult',
				'sunGlassShadowX', 'sunGlassShadowY', 'sunGlassBridgeWidthMult', 'sunGlassTempleWidthMult',
				'snowflakeSize1', 'snowflakeSize2', 'snowflakeSize3', 'snowflakeSize4', 'snowflakeSize5',
				'breezeSpeed', 'breezeStrength',
				'discoSize', 'discoMirrorRows', 'discoTurnSpeed', 'discoDropSeconds', 'discoChainLength', 'discoGlow', 'discoBeams', 'discoSpots',
				'discoLean', 'discoLeanLimit', 'discoSpring', 'discoDamping', 'discoChainBelly',
				'gramophoneSizeOff', 'gramophoneSizeOn', 'gramophoneVolume', 'gramophoneSecondsPerTurn', 'gramophoneScratchVolume'
			];
		}

		open() {
			const existingPanel = document.getElementById('snow-control-panel');
			if (existingPanel) { existingPanel.remove(); return; }

			const defaults = this.buildDefaults();
			const html = this.buildPanelHTML(defaults);

			const panel = document.createElement('div');
			panel.id = 'snow-control-panel';
			panel.innerHTML = html;
			document.body.appendChild(panel);
		}

		buildDefaults() {
			const defaults = {};
			for (const k in this.originalDefaults) {
				const orig = this.originalDefaults[k];
				if (typeof orig === 'boolean') {
					const stored = localStorage.getItem('snow_' + k);
					defaults[k] = stored !== null ? stored === 'true' : orig;
				} else if (typeof orig[0] === 'string') {
					const s0 = localStorage.getItem('snow_' + k + '_0');
					const s1 = localStorage.getItem('snow_' + k + '_1');
					defaults[k] = [s0 !== null ? s0 : orig[0], s1 !== null ? s1 : orig[1]];
				} else {
					const s0 = localStorage.getItem('snow_' + k + '_0');
					const s1 = localStorage.getItem('snow_' + k + '_1');
					defaults[k] = [s0 !== null ? parseFloat(s0) : orig[0], s1 !== null ? parseFloat(s1) : orig[1]];
				}
			}
			return defaults;
		}

		resetKeys(keys, containerId) {
			const sizeKeys = ['snowflakeSize1', 'snowflakeSize2', 'snowflakeSize3', 'snowflakeSize4', 'snowflakeSize5'];
			const snowflakePhysicsKeys = ['speed', 'opacity', 'drift', 'velocityX', 'airResistance', 'turbulence', 'wobbleY', 'wobbleYSpeed', 'wobbleYMax', 'wobbleX', 'wobbleXSpeed', 'wobbleXMax', 'swayAngle', 'swaySpeed', 'swayAmount', 'swayAngle2', 'swaySpeed2', 'swayAmount2', 'rotation', 'rotationSpeed', 'rotationX', 'rotationXSpeed', 'rotationY', 'rotationYSpeed', 'windStrength', 'windDuration', 'windInterval', 'breezeSpeed', 'breezeStrength'];

			let needsSnowflakeReinit = false;
			let needsSizeUpdate = false;
			let needsStarReinit = false;
			let needsStarBlinkReinit = false;
			let needsStarAppearanceReinit = false;

			for (const k of keys) {
				if (this.originalDefaults[k] !== undefined) {
					const orig = this.originalDefaults[k];
					if (typeof orig === 'boolean') {
						localStorage.setItem('snow_' + k, orig);
					} else {
						localStorage.setItem('snow_' + k + '_0', orig[0]);
						localStorage.setItem('snow_' + k + '_1', orig[1]);
					}

					if (this.snowflakeCountKeys.includes(k)) needsSnowflakeReinit = true;
					if (sizeKeys.includes(k)) needsSizeUpdate = true;
					if (this.starCountKeys.includes(k)) needsStarReinit = true;
					if (this.starBlinkKeys.includes(k) || k === 'starAnimationEnabled') needsStarBlinkReinit = true;
					if (this.starAppearanceKeys.includes(k)) needsStarAppearanceReinit = true;
				}
			}

			if (containerId) {
				const container = document.getElementById(containerId);
				if (container) {
					for (const k of keys) {
						if (this.originalDefaults[k] !== undefined) {
							const orig = this.originalDefaults[k];
							const pg = container.querySelector(`.pg[data-key="${k}"]`);
							if (!pg) continue;
							const inputs = pg.querySelectorAll('input');
							if (typeof orig === 'boolean') {
								inputs.forEach(input => { if (input.type === 'checkbox') input.checked = orig; });
							} else if (typeof orig[0] === 'string') {
								inputs.forEach(input => { if (input.type === 'color' || input.type === 'text') input.value = orig[0]; });
							} else {
								let idx = 0;
								inputs.forEach(input => { if (input.type === 'number' && idx < 2) { input.value = orig[idx]; idx++; } });
							}
						}
					}
				}
			}

			if (needsSizeUpdate) this.engine.updateSizes();
			if (needsSnowflakeReinit) this.engine.reinitSnowflakes();
			if (needsStarReinit) this.engine.reinitStars();
			if (needsStarBlinkReinit) this.engine.reinitStarsBlinkParams();
			if (needsStarAppearanceReinit) this.engine.updateStarAppearance();
		}

		getAllGroupKeys(group) {
			let keys = [];
			if (group.isParent) {
				for (const childName in group.children) {
					keys = keys.concat(group.children[childName]);
				}
			} else {
				keys = group.keys;
			}
			return keys;
		}

		generateInputHtml(k, defaults) {
			if (!(k in defaults)) return '';

			const sizeKeys = ['snowflakeSize1', 'snowflakeSize2', 'snowflakeSize3', 'snowflakeSize4', 'snowflakeSize5'];

			let onchangeExtra = '';
			if (this.snowflakeCountKeys.includes(k)) {
				onchangeExtra = 'snowEngine.reinitSnowflakes();';
			} else if (sizeKeys.includes(k)) {
				onchangeExtra = 'snowEngine.updateSizes();';
			} else if (this.starCountKeys.includes(k)) {
				onchangeExtra = 'snowEngine.reinitStars();';
			} else if (this.starBlinkKeys.includes(k) || k === 'starAnimationEnabled') {
				onchangeExtra = 'snowEngine.reinitStarsBlinkParams();';
			} else if (this.starAppearanceKeys.includes(k)) {
				onchangeExtra = 'snowEngine.updateStarAppearance();';
			}

			let inputHtml = '';

			if (this.visibilityKeys.includes(k)) {
				const isChecked = defaults[k] === true;
				inputHtml = `<div class="input-row"><input type="checkbox" ${isChecked ? 'checked' : ''} onchange="localStorage.setItem('snow_${k}',this.checked);${onchangeExtra}"></div>`;
			} else if (this.colorKeys.includes(k)) {
				inputHtml = `<div class="input-row"><input type="color" value="${defaults[k][0]}" onchange="localStorage.setItem('snow_${k}_0',this.value);localStorage.setItem('snow_${k}_1',this.value);this.nextElementSibling.value=this.value;${onchangeExtra}"><input type="text" value="${defaults[k][0]}" style="width:90px;" onchange="localStorage.setItem('snow_${k}_0',this.value);localStorage.setItem('snow_${k}_1',this.value);this.previousElementSibling.value=this.value;${onchangeExtra}"></div>`;
			} else if (this.singleValueKeys.includes(k)) {
				inputHtml = `<div class="input-row"><span class="input-label">value:</span><input type="number" step="any" value="${defaults[k][0]}" onchange="localStorage.setItem('snow_${k}_0',this.value);localStorage.setItem('snow_${k}_1',this.value);${onchangeExtra}"></div>`;
			} else {
				inputHtml = `<div class="input-row"><span class="input-label">min:</span><input type="number" step="any" value="${defaults[k][0]}" onchange="localStorage.setItem('snow_${k}_0',this.value);${onchangeExtra}"><span class="input-label">max:</span><input type="number" step="any" value="${defaults[k][1]}" onchange="localStorage.setItem('snow_${k}_1',this.value);${onchangeExtra}"></div>`;
			}

			return `<div class="pg" data-key="${k}"><label>${k}</label>${inputHtml}</div>`;
		}

		buildPanelHTML(defaults) {
			let html = `
<style>
	#snow-control-panel{position:fixed;top:0;right:0;width:420px;height:100vh;background:rgba(20,20,30,0.97);color:#fff;z-index:999999;overflow-y:auto;padding:20px;box-sizing:border-box;font:15px Arial,sans-serif;box-shadow:-5px 0 25px rgba(0,0,0,0.6)}
	#snow-control-panel h2{margin:0 0 15px 0;font-size:22px;border-bottom:2px solid #444;padding-bottom:10px}
	#snow-control-panel .accordion{margin-bottom:8px;border-radius:6px;overflow:hidden;background:rgba(255,255,255,0.03)}
	#snow-control-panel .accordion-header{background:rgba(255,255,255,0.08);padding:12px 15px;cursor:pointer;font-size:15px;font-weight:bold;display:flex;justify-content:space-between;align-items:center;user-select:none;transition:background 0.2s}
	#snow-control-panel .accordion-header:hover{background:rgba(255,255,255,0.12)}
	#snow-control-panel .accordion-header .arrow{transition:transform 0.3s;font-size:12px}
	#snow-control-panel .accordion-header.open .arrow{transform:rotate(180deg)}
	#snow-control-panel .accordion-content{max-height:0;overflow:hidden;transition:max-height 0.3s ease-out;padding:0 15px}
	#snow-control-panel .accordion-content.open{max-height:5000px;padding:10px 15px}
	#snow-control-panel .accordion.nested{margin:5px 0;background:rgba(255,255,255,0.02)}
	#snow-control-panel .accordion.nested .accordion-header{background:rgba(255,255,255,0.05);padding:10px 12px;font-size:14px}
	#snow-control-panel .accordion.nested .accordion-header:hover{background:rgba(255,255,255,0.08)}
	#snow-control-panel .accordion.parent>.accordion-header{background:rgba(100,150,255,0.15);font-size:16px}
	#snow-control-panel .accordion.parent>.accordion-header:hover{background:rgba(100,150,255,0.22)}
	#snow-control-panel .accordion.parent>.accordion-content{padding-left:5px;padding-right:5px}
	#snow-control-panel .pg{margin:8px 0;padding:8px 10px;background:rgba(255,255,255,0.05);border-radius:4px}
	#snow-control-panel label{color:#ddd;font-size:13px;font-weight:bold;display:block;margin-bottom:5px}
	#snow-control-panel input[type="number"],#snow-control-panel input[type="text"]{width:80px;padding:6px 8px;margin:3px 5px;border:1px solid #444;background:#222;color:#fff;border-radius:4px;font-size:14px}
	#snow-control-panel input[type="color"]{width:50px;height:32px;padding:0;margin:3px 5px;border:1px solid #444;border-radius:4px;cursor:pointer}
	#snow-control-panel input[type="checkbox"]{width:20px;height:20px;margin:5px;cursor:pointer}
	#snow-control-panel .input-row{display:flex;align-items:center;flex-wrap:wrap}
	#snow-control-panel .input-label{color:#888;font-size:12px;min-width:35px}
	#snow-control-panel button{padding:8px 12px;margin:4px;border:none;border-radius:5px;cursor:pointer;font-size:12px;font-weight:bold;transition:opacity 0.2s}
	#snow-control-panel button:hover{opacity:0.85}
	#snow-control-panel .btn-close{position:absolute;top:15px;right:15px;background:#c33;color:#fff;width:32px;height:32px;padding:0;border-radius:50%;font-size:20px;line-height:32px}
	#snow-control-panel .btn-reset{background:#f60;color:#fff}
	#snow-control-panel .btn-reset-small{background:#885;color:#fff;font-size:10px;padding:5px 8px;margin-left:auto}
	#snow-control-panel .btn-reset-section{background:#664;color:#fff;font-size:11px;padding:6px 10px;margin:5px 0}
	#snow-control-panel .buttons-row{margin-top:20px;padding-top:15px;border-top:1px solid #444;display:flex;flex-wrap:wrap;justify-content:center}
	#snow-control-panel .section-footer{margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);display:flex;justify-content:flex-end}
</style>
<button class="btn-close" onclick="document.getElementById('snow-control-panel').remove()">×</button>
<h2>🎛️ Control Panel</h2>
			`;

			let groupIndex = 0;
			for (const groupName in this.groups) {
				const group = this.groups[groupName];
				const parentId = 'accordion_' + groupIndex;
				const allGroupKeys = this.getAllGroupKeys(group);
				const allGroupKeysJson = JSON.stringify(allGroupKeys);

				if (group.isParent) {
					html += `<div class="accordion parent"><div class="accordion-header" onclick="this.classList.toggle('open');document.getElementById('${parentId}').classList.toggle('open');"><span>${groupName}</span><span class="arrow">▼</span></div><div class="accordion-content" id="${parentId}">`;

					let childIndex = 0;
					for (const childName in group.children) {
						const childKeys = group.children[childName];
						const childId = parentId + '_child_' + childIndex;
						const childKeysJson = JSON.stringify(childKeys);

						html += `<div class="accordion nested"><div class="accordion-header" onclick="event.stopPropagation();this.classList.toggle('open');document.getElementById('${childId}').classList.toggle('open');"><span>${childName}</span><span class="arrow">▼</span></div><div class="accordion-content" id="${childId}">`;

						for (const k of childKeys) {
							html += this.generateInputHtml(k, defaults);
						}

						html += `<div class="section-footer"><button class="btn-reset-small" onclick="event.stopPropagation();snowEngine.dashboard.resetKeys(${childKeysJson.replace(/"/g, '&quot;')},'${childId}');">Reset ${childName}</button></div></div></div>`;
						childIndex++;
					}

					html += `<div class="section-footer"><button class="btn-reset-section" onclick="event.stopPropagation();snowEngine.dashboard.resetKeys(${allGroupKeysJson.replace(/"/g, '&quot;')},'${parentId}');">Reset All ${groupName}</button></div></div></div>`;
				} else {
					html += `<div class="accordion"><div class="accordion-header" onclick="this.classList.toggle('open');document.getElementById('${parentId}').classList.toggle('open');"><span>${groupName}</span><span class="arrow">▼</span></div><div class="accordion-content" id="${parentId}">`;

					for (const k of group.keys) {
						html += this.generateInputHtml(k, defaults);
					}

					html += `<div class="section-footer"><button class="btn-reset-small" onclick="event.stopPropagation();snowEngine.dashboard.resetKeys(${allGroupKeysJson.replace(/"/g, '&quot;')},'${parentId}');">Reset ${groupName}</button></div></div></div>`;
				}
				groupIndex++;
			}

			html += `<div class="buttons-row"><button class="btn-reset" onclick="snowEngine.dashboard.resetAll()">🔄 Reset All to Defaults</button></div>`;

			return html;
		}

		resetAll() {
			for (const k in this.originalDefaults) {
				const v = this.originalDefaults[k];
				if (typeof v === 'boolean') {
					localStorage.setItem('snow_' + k, v);
				} else {
					localStorage.setItem('snow_' + k + '_0', v[0]);
					localStorage.setItem('snow_' + k + '_1', v[1]);
				}
			}
			this.engine.reinitSnowflakes();
			this.engine.reinitStars();
			this.engine.reinitStarsBlinkParams();
			this.engine.updateStarAppearance();
			document.getElementById('snow-control-panel').remove();
			this.open();
		}
	}

	// ==================== SETTINGS BUTTON CLASS ====================
	class SettingsButton {
		constructor(engine) {
			this.engine = engine;
			this.size = 50;
			this.x = 0;
			this.y = 0;
			this.rotation = 0;
			this.isHovered = false;
			this.mask = null;
			this.updatePosition();
			this.createMask();
		}

		updatePosition() {
			this.x = this.engine.W - this.size - 25;
			this.y = this.engine.H - this.size - 125 - this.engine.bottomInset; // new here: the gear stays above the site's footer
			if (this.mask) {
				this.mask.style.left = this.x + 'px';
				this.mask.style.top = this.y + 'px';
			}
		}

		createMask() {
			if (this.mask) {
				this.mask.remove();
			}

			this.mask = document.createElement('div');
			this.mask.id = 'snow-settings-mask';
			this.mask.style.cssText = `
				position: absolute;
				width: ${this.size}px;
				height: ${this.size}px;
				left: ${this.x}px;
				top: ${this.y}px;
				cursor: pointer;
				z-index: 9999;
				border-radius: 50%;
			`;

			this.updateMaskGear();

			this.mask.addEventListener('mouseenter', () => {
				this.isHovered = true;
			});

			this.mask.addEventListener('mouseleave', () => {
				this.isHovered = false;
			});

			this.mask.addEventListener('click', () => {
				this.engine.open_parametar_dashboard();
			});

			// (Here the wrapper is already positioned by the page's stylesheet: it fills the window.)
			this.engine.canvas.parentElement.appendChild(this.mask);
		}

		getGearPath(cx, cy, outerR, toothHeight, teeth) {
			let pathD = '';
			for (let i = 0; i < teeth; i++) {
				const angle1 = (i / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle15 = ((i + 0.15) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle2 = ((i + 0.3) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle3 = ((i + 0.5) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle4 = ((i + 0.7) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle45 = ((i + 0.85) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle5 = ((i + 1) / teeth) * Math.PI * 2 - Math.PI / 2;

				const x1 = cx + Math.cos(angle1) * outerR;
				const y1 = cy + Math.sin(angle1) * outerR;
				const x15 = cx + Math.cos(angle15) * (outerR + toothHeight * 0.3);
				const y15 = cy + Math.sin(angle15) * (outerR + toothHeight * 0.3);
				const x2 = cx + Math.cos(angle2) * (outerR + toothHeight);
				const y2 = cy + Math.sin(angle2) * (outerR + toothHeight);
				const x3 = cx + Math.cos(angle3) * (outerR + toothHeight * 1.1);
				const y3 = cy + Math.sin(angle3) * (outerR + toothHeight * 1.1);
				const x4 = cx + Math.cos(angle4) * (outerR + toothHeight);
				const y4 = cy + Math.sin(angle4) * (outerR + toothHeight);
				const x45 = cx + Math.cos(angle45) * (outerR + toothHeight * 0.3);
				const y45 = cy + Math.sin(angle45) * (outerR + toothHeight * 0.3);
				const x5 = cx + Math.cos(angle5) * outerR;
				const y5 = cy + Math.sin(angle5) * outerR;

				if (i === 0) {
					pathD += `M ${x1} ${y1} `;
				}
				pathD += `Q ${x15} ${y15} ${x2} ${y2} `;
				pathD += `L ${x3} ${y3} `;
				pathD += `L ${x4} ${y4} `;
				pathD += `Q ${x45} ${y45} ${x5} ${y5} `;
			}
			pathD += 'Z';
			return pathD;
		}

		updateMaskGear() {
			const size = this.size;
			const cx = size / 2;
			const cy = size / 2;
			const outerR = size * 0.36;
			const innerR = size * 0.20;
			const holeR = size * 0.18;
			const toothHeight = size * 0.08;
			const teeth = 12;

			const pathD = this.getGearPath(cx, cy, outerR, toothHeight, teeth);

			this.mask.innerHTML = `
			<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" id="mask-svg">
				<defs>
					<linearGradient id="maskGearGrad" x1="0%" y1="0%" x2="100%" y2="100%">
						<stop offset="0%" style="stop-color:#d42426"/>
						<stop offset="25%" style="stop-color:#1e7a1e"/>
						<stop offset="50%" style="stop-color:#d42426"/>
						<stop offset="75%" style="stop-color:#1e7a1e"/>
						<stop offset="100%" style="stop-color:#d42426"/>
					</linearGradient>
					<linearGradient id="maskGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
						<stop offset="0%" style="stop-color:#ffe066"/>
						<stop offset="50%" style="stop-color:#ffd700"/>
						<stop offset="100%" style="stop-color:#b8960b"/>
					</linearGradient>
					<radialGradient id="maskCenterGrad" cx="35%" cy="35%" r="60%">
						<stop offset="0%" style="stop-color:#fffacd"/>
						<stop offset="40%" style="stop-color:#ffd700"/>
						<stop offset="100%" style="stop-color:#cd9b1d"/>
					</radialGradient>
					<radialGradient id="maskHoleGrad" cx="40%" cy="40%" r="60%">
						<stop offset="0%" style="stop-color:#2a2a4a"/>
						<stop offset="100%" style="stop-color:#0a0a1a"/>
					</radialGradient>
					<filter id="maskGlow" x="-20%" y="-20%" width="140%" height="140%">
						<feGaussianBlur stdDeviation="0.8" result="blur"/>
						<feMerge>
							<feMergeNode in="blur"/>
							<feMergeNode in="SourceGraphic"/>
						</feMerge>
					</filter>
					<filter id="maskInnerShadow" x="-50%" y="-50%" width="200%" height="200%">
						<feOffset dx="1" dy="1"/>
						<feGaussianBlur stdDeviation="1" result="shadow"/>
						<feComposite in="SourceGraphic" in2="shadow" operator="over"/>
					</filter>
				</defs>
			<g id="mask-gear-group" filter="url(#maskGlow)">
			<!-- Main gear body -->
			<path d="${pathD}" fill="url(#maskGearGrad)" stroke="url(#maskGoldGrad)" stroke-width="2.5"/>

				<!-- Inner gold ring -->
			<circle cx="${cx}" cy="${cy}" r="${innerR + 3}" fill="none" stroke="url(#maskGoldGrad)" stroke-width="3"/>

				<!-- Inner circle -->
			<circle cx="${cx}" cy="${cy}" r="${innerR}" fill="url(#maskCenterGrad)" filter="url(#maskInnerShadow)"/>

				<!-- Decorative ring -->
			<circle cx="${cx}" cy="${cy}" r="${innerR * 0.7}" fill="none" stroke="rgba(139,69,19,0.4)" stroke-width="1.5"/>

				<!-- Center hole -->
			<circle cx="${cx}" cy="${cy}" r="${holeR}" fill="url(#maskHoleGrad)" stroke="#8b4513" stroke-width="1"/>

				<!-- Holly leaves -->
			<g transform="translate(${cx}, ${cy - innerR * 0.45})">
			<ellipse cx="-4" cy="0" rx="5" ry="3" fill="#228b22" transform="rotate(-30)"/>
			<ellipse cx="4" cy="0" rx="5" ry="3" fill="#228b22" transform="rotate(30)"/>
			<circle cx="0" cy="-2" r="2.5" fill="#cc0000"/>
			<circle cx="-2" cy="0" r="2" fill="#cc0000"/>
			<circle cx="2" cy="0" r="2" fill="#cc0000"/>
			</g>

				<!-- Small stars -->
			<text x="${cx - innerR * 0.5}" y="${cy + innerR * 0.5}" font-size="8" fill="#ffd700">✦</text>
			<text x="${cx + innerR * 0.35}" y="${cy + innerR * 0.5}" font-size="8" fill="#ffd700">✦</text>
				<!-- Candy cane stripes on teeth (decorative dots) -->
			${Array.from({length: 6}, (_, i) => {
			const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
			const dx = cx + Math.cos(angle) * (outerR + toothHeight * 0.5);
			const dy = cy + Math.sin(angle) * (outerR + toothHeight * 0.5);
			return `<circle cx="${dx}" cy="${dy}" r="3" fill="${i % 2 === 0 ? '#ffffff' : '#cc0000'}" opacity="0.9"/>`;
			}).join('')}
			</g>
				<!-- Hover overlay -->
			<circle cx="${cx}" cy="${cy}" r="${outerR + toothHeight + 5}" fill="rgba(255,215,0,0)" id="mask-hover-overlay" style="transition: fill 0.3s ease;"/>
			</svg>
			`;

			// Add hover effect to overlay
			const overlay = this.mask.querySelector('#mask-hover-overlay');
			this.mask.addEventListener('mouseenter', () => {
				overlay.setAttribute('fill', 'rgba(255,215,0,0.12)');
			});
			this.mask.addEventListener('mouseleave', () => {
				overlay.setAttribute('fill', 'rgba(255,215,0,0)');
			});
		}

		draw() {
			const ctx = this.engine.ctx;
			const cx = this.x + this.size / 2;
			const cy = this.y + this.size / 2;
			const outerR = this.size * 0.36;
			const innerR = this.size * 0.20;
			const holeR = this.size * 0.18;
			const toothHeight = this.size * 0.08;
			const teeth = 12;

			// Rotate when hovered
			if (this.isHovered) {
				this.rotation += 0.025;
			}

			// Sync mask rotation
			if (this.mask) {
				const gearGroup = this.mask.querySelector('#mask-gear-group');
				if (gearGroup) {
					gearGroup.setAttribute('transform', `rotate(${this.rotation * 180 / Math.PI}, ${this.size/2}, ${this.size/2})`);
				}
			}

			ctx.save();
			ctx.translate(cx, cy);
			ctx.rotate(this.rotation);

			// Outer glow (subtle)
			const glowGrad = ctx.createRadialGradient(0, 0, outerR * 0.8, 0, 0, outerR * 1.3);
			glowGrad.addColorStop(0, 'rgba(255, 215, 0, 0.15)');
			glowGrad.addColorStop(0.6, 'rgba(255, 200, 100, 0.05)');
			glowGrad.addColorStop(1, 'transparent');
			ctx.fillStyle = glowGrad;
			ctx.beginPath();
			ctx.arc(0, 0, outerR * 1.3, 0, Math.PI * 2);
			ctx.fill();

			// Draw gear teeth with curved edges
			ctx.beginPath();
			for (let i = 0; i < teeth; i++) {
				const angle1 = (i / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle15 = ((i + 0.15) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle2 = ((i + 0.3) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle3 = ((i + 0.5) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle4 = ((i + 0.7) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle45 = ((i + 0.85) / teeth) * Math.PI * 2 - Math.PI / 2;
				const angle5 = ((i + 1) / teeth) * Math.PI * 2 - Math.PI / 2;

				const x1 = Math.cos(angle1) * outerR;
				const y1 = Math.sin(angle1) * outerR;
				const x15 = Math.cos(angle15) * (outerR + toothHeight * 0.3);
				const y15 = Math.sin(angle15) * (outerR + toothHeight * 0.3);
				const x2 = Math.cos(angle2) * (outerR + toothHeight);
				const y2 = Math.sin(angle2) * (outerR + toothHeight);
				const x3 = Math.cos(angle3) * (outerR + toothHeight * 1.1);
				const y3 = Math.sin(angle3) * (outerR + toothHeight * 1.1);
				const x4 = Math.cos(angle4) * (outerR + toothHeight);
				const y4 = Math.sin(angle4) * (outerR + toothHeight);
				const x45 = Math.cos(angle45) * (outerR + toothHeight * 0.3);
				const y45 = Math.sin(angle45) * (outerR + toothHeight * 0.3);
				const x5 = Math.cos(angle5) * outerR;
				const y5 = Math.sin(angle5) * outerR;

				if (i === 0) {
					ctx.moveTo(x1, y1);
				}
				ctx.quadraticCurveTo(x15, y15, x2, y2);
				ctx.lineTo(x3, y3);
				ctx.lineTo(x4, y4);
				ctx.quadraticCurveTo(x45, y45, x5, y5);
			}
			ctx.closePath();

			// Christmas gradient - alternating red and green
			const gearGrad = ctx.createConicGradient(0, 0, 0);
			for (let i = 0; i < 8; i++) {
				gearGrad.addColorStop(i / 8, i % 2 === 0 ? '#d42426' : '#1e7a1e');
				gearGrad.addColorStop((i + 1) / 8, i % 2 === 0 ? '#1e7a1e' : '#d42426');
			}
			ctx.fillStyle = gearGrad;
			ctx.fill();

			// Gold border with subtle glow
			ctx.shadowColor = '#ffd700';
			ctx.shadowBlur = 3;
			ctx.strokeStyle = '#ffd700';
			ctx.lineWidth = 2;
			ctx.stroke();
			ctx.shadowBlur = 0;

			// Inner gold ring
			ctx.strokeStyle = '#ffd700';
			ctx.lineWidth = 3;
			ctx.beginPath();
			ctx.arc(0, 0, innerR + 3, 0, Math.PI * 2);
			ctx.stroke();

			// Inner circle with metallic gold gradient
			const innerGrad = ctx.createRadialGradient(-innerR * 0.3, -innerR * 0.3, 0, 0, 0, innerR);
			innerGrad.addColorStop(0, '#fffacd');
			innerGrad.addColorStop(0.3, '#ffd700');
			innerGrad.addColorStop(0.7, '#daa520');
			innerGrad.addColorStop(1, '#cd9b1d');
			ctx.fillStyle = innerGrad;
			ctx.beginPath();
			ctx.arc(0, 0, innerR, 0, Math.PI * 2);
			ctx.fill();

			// Decorative ring
			ctx.strokeStyle = 'rgba(139, 69, 19, 0.4)';
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.arc(0, 0, innerR * 0.7, 0, Math.PI * 2);
			ctx.stroke();

			// Center hole with depth effect
			const holeGrad = ctx.createRadialGradient(-holeR * 0.2, -holeR * 0.2, 0, 0, 0, holeR);
			holeGrad.addColorStop(0, '#2a2a4a');
			holeGrad.addColorStop(1, '#0a0a1a');
			ctx.fillStyle = holeGrad;
			ctx.beginPath();
			ctx.arc(0, 0, holeR, 0, Math.PI * 2);
			ctx.fill();
			ctx.strokeStyle = '#8b4513';
			ctx.lineWidth = 1;
			ctx.stroke();

			// Holly decoration at top
			ctx.save();
			ctx.translate(0, -innerR * 0.45);

			// Holly leaves
			ctx.fillStyle = '#228b22';
			ctx.beginPath();
			ctx.ellipse(-5, 2, 6, 3.5, -0.5, 0, Math.PI * 2);
			ctx.fill();
			ctx.beginPath();
			ctx.ellipse(5, 2, 6, 3.5, 0.5, 0, Math.PI * 2);
			ctx.fill();

			// Holly berries
			ctx.fillStyle = '#cc0000';
			ctx.beginPath();
			ctx.arc(0, -1, 3, 0, Math.PI * 2);
			ctx.fill();
			ctx.beginPath();
			ctx.arc(-3, 2, 2.5, 0, Math.PI * 2);
			ctx.fill();
			ctx.beginPath();
			ctx.arc(3, 2, 2.5, 0, Math.PI * 2);
			ctx.fill();

			// Berry highlights
			ctx.fillStyle = 'rgba(255,255,255,0.4)';
			ctx.beginPath();
			ctx.arc(-0.5, -2, 1, 0, Math.PI * 2);
			ctx.fill();

			ctx.restore();

			// Small decorative stars
			ctx.fillStyle = '#ffd700';
			ctx.font = '8px Arial';
			ctx.fillText('✦', -innerR * 0.55, innerR * 0.5);
			ctx.fillText('✦', innerR * 0.4, innerR * 0.5);

			// Candy cane style dots on alternating teeth
			for (let i = 0; i < 6; i++) {
				const angle = (i / 6) * Math.PI * 2;
				const dx = Math.cos(angle) * (outerR + toothHeight * 0.5);
				const dy = Math.sin(angle) * (outerR + toothHeight * 0.5);
				ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#cc0000';
				ctx.globalAlpha = 0.9;
				ctx.beginPath();
				ctx.arc(dx, dy, 3, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;

			// Sparkle effect when hovered
			if (this.isHovered) {
				ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
				const sparkleTime = Date.now() / 200;
				for (let i = 0; i < 4; i++) {
					const angle = sparkleTime + (i / 4) * Math.PI * 2;
					const dist = outerR + toothHeight + 8;
					const sx = Math.cos(angle) * dist;
					const sy = Math.sin(angle) * dist;
					ctx.beginPath();
					ctx.arc(sx, sy, 2, 0, Math.PI * 2);
					ctx.fill();
				}
			}

			ctx.restore();
		}

		destroy() {
			if (this.mask) {
				this.mask.remove();
				this.mask = null;
			}
		}
	}


	// ==================== SNOW ENGINE CLASS ====================
	class SnowEngine {
		constructor(canvas, bottomInset) {
			this.stopped = false;
			this.bottomInset = bottomInset;
			this.canvas = canvas;
			// New here: see the note at the top of the file.
			this.backgroundStale = true;
			this.frame = 0;
			this.gl = SnowGL.create(canvas, () => {
				this.backgroundStale = true;
				this.gl.setSprites(this.snowflakeCache);
			});
			this.paint = this.gl ? document.createElement('canvas') : canvas;
			this.ctx = this.paint.getContext('2d');
			this.gearPaint = document.createElement('canvas');
			this.bodyPaint = document.createElement('canvas');
			this.middleLayer = null; // new here: () => { source, x, y, width, height } | null, drawn among the snowflakes
			this.snowDue = 0; // the part of a snowflake that is due but not yet a whole one (see maintainConstantSnowfall)
			this.skipBody = false; // true with WebGL: the sky is painted without its sun or moon, which is a layer of its own
			this.hasIntro = this.gl !== null && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			this.introStart = performance.now();
			this.snowDivWrapper = this.canvas.parentElement;

			this.W = 0;
			this.H = 0;
			this.isDarkTheme = false;

			this.snowflakes = [];
			this.stars = [];
			this.piledSnowflakes = [];
			this.starsCanvas = null;
			this.starsCtx = null;

			this.snowflakeCache = [];
			this.sizes = [5.32, 7.99, 10.65, 13.31, 15.97];
			this.designs = 24;
			this.total = 0;

			this.globalWind = 0;
			this.globalWindTarget = 0;
			this.breezeAngle = 0;
			this.isWindy = false;

			this.pileThreshold = 60;
			this.snowflakesToRemove = 80;
			this.numZones = 10;

			this.dashboard = new ParameterDashboard(this);
			this.settingsButton = null;

			this.themeObserver = null;

			this.init();
		}

		init() {
			this.isDarkTheme = this.checkDarkTheme();
			this.setupThemeObserver();
			this.resize();
			this.rebuildSnowflakeCache();
			this.updateSizes();
			this.initStars();
			this.reinitSnowflakes();
			this.settingsButton = new SettingsButton(this);
			this.setupEventListeners();

			requestAnimationFrame(() => {
				this.resize();
				setTimeout(() => this.resize(), 100);
			});

			setTimeout(() => this.initialRender(), 150);
			setTimeout(() => this.triggerWind(), 2500);

			this.animate();
		}
		hexToRgba(hex, alpha) {
			const r = parseInt(hex.slice(1, 3), 16);
			const g = parseInt(hex.slice(3, 5), 16);
			const b = parseInt(hex.slice(5, 7), 16);
			return `rgba(${r}, ${g}, ${b}, ${alpha})`;
		}
		checkDarkTheme() {
			return !document.documentElement.classList.contains('light');
		}

		setupThemeObserver() {
			this.themeObserver = new MutationObserver(() => {
				const wasDark = this.isDarkTheme;
				this.isDarkTheme = this.checkDarkTheme();
				this.backgroundStale = true;
				if (wasDark !== this.isDarkTheme) {
					this.initStars();
				}
			});
			this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
		}

		setupEventListeners() {
			this.onResize = () => this.resize();
			window.addEventListener('resize', this.onResize);
		}

		// New here: ends the animation and takes away everything the scene added to the page.
		stop() {
			this.stopped = true;
			this.gl?.destroy();
			this.themeObserver.disconnect();
			window.removeEventListener('resize', this.onResize);
			this.settingsButton.mask?.remove();
			document.getElementById('snow-control-panel')?.remove();
			delete window.snowEngine;
			delete window.open_parametar_dashboard;
		}

		open_parametar_dashboard() {
			this.dashboard.open();
		}

		randomRange(min, max) {
			return Math.random() * (max - min) + min;
		}

		getSnowParam(name, defMin, defMax) {
			const sMin = localStorage.getItem('snow_' + name + '_0');
			const sMax = localStorage.getItem('snow_' + name + '_1');
			if (typeof defMin === 'string') {
				return [sMin !== null ? sMin : defMin, sMax !== null ? sMax : defMax];
			}
			return [sMin !== null ? parseFloat(sMin) : defMin, sMax !== null ? parseFloat(sMax) : defMax];
		}

		getSnowParamBool(name, defaultVal) {
			const stored = localStorage.getItem('snow_' + name);
			if (stored !== null) {
				return stored === 'true';
			}
			return defaultVal;
		}

		resize() {
			if (!this.snowDivWrapper) {
				this.W = this.canvas.width = window.innerWidth;
				this.H = this.canvas.height = window.innerHeight;
				this.syncGL();
				this.canvas.style.width = this.W + 'px';
				this.canvas.style.height = this.H + 'px';
				this.drawBackground();
				return;
			}

			let width = this.snowDivWrapper.offsetWidth;
			let height = this.snowDivWrapper.offsetHeight;

			if (!width || width === 0) width = window.innerWidth;
			if (!height || height === 0) height = window.innerHeight;

			const canvasHeight = Math.max(400, height + 100);

			this.canvas.style.width = width + 'px';
			this.canvas.style.height = canvasHeight + 'px';
			this.W = this.canvas.width = width;
			this.H = this.canvas.height = canvasHeight;
			this.syncGL();
			this.drawBackground();
			this.initStars();

			if (this.settingsButton) {
				this.settingsButton.updatePosition();
			}
		}

		// New here: the painting canvas and the WebGL picture follow the size of the visible canvas.
		syncGL() {
			if (!this.gl) return;
			this.paint.width = this.W;
			this.paint.height = this.H;
			this.gl.resize(this.W, this.H);
			this.backgroundStale = true;
		}

		// New here: ms since the opening began; past its end when there is none.
		introTime() {
			return this.hasIntro ? performance.now() - this.introStart : Infinity;
		}

		// New here: when the sun or the moon starts to glide in, and the snow with it. The light theme has no stars
		// to wait for.
		bodyStartTime() {
			return this.isDarkTheme && this.stars.length > 0 ? INTRO.bodyStart : 300;
		}

		// New here: the sun or the moon alone, painted by its own code on a canvas of its own.
		paintBody() {
			this.bodyPaint.width = this.W;
			this.bodyPaint.height = this.H;
			const sceneCtx = this.ctx;
			this.ctx = this.bodyPaint.getContext('2d');
			this.skipBody = false;
			if (this.isDarkTheme) this.drawMoon();
			else this.drawSun();
			this.skipBody = true;
			this.ctx = sceneCtx;
			this.gl.setBody(this.bodyPaint);
		}

		// New here: the gear is drawn by its own code on a small canvas and laid over the frame.
		drawGearGL() {
			const button = this.settingsButton;
			const margin = 50; // room for its sparkles
			const side = button.size + margin * 2;
			if (this.gearPaint.width !== side) {
				this.gearPaint.width = this.gearPaint.height = side;
			}
			const gearCtx = this.gearPaint.getContext('2d');
			gearCtx.setTransform(1, 0, 0, 1, 0, 0);
			gearCtx.clearRect(0, 0, side, side);
			gearCtx.translate(margin - button.x, margin - button.y);
			const sceneCtx = this.ctx;
			this.ctx = gearCtx;
			button.draw();
			this.ctx = sceneCtx;
			this.gl.drawOverlay(this.gearPaint, button.x - margin, button.y - margin);
		}

		getWrapperBottom() {
			return this.snowDivWrapper ? this.snowDivWrapper.offsetHeight : this.H;
		}

		getCanvasBottom() {
			return this.H;
		}

		getZone(x) {
			const zoneWidth = this.W / this.numZones;
			return Math.floor(x / zoneWidth);
		}

		getBreezeSpeed() {
			return this.getSnowParam('breezeSpeed', 0.003, 0.003)[0];
		}

		getBreezeStrength() {
			return this.getSnowParam('breezeStrength', 0.25, 0.25)[0];
		}

		// ========== SNOWFLAKE CACHE ==========
		drawArm(ctx, length, design) {
			length = Math.abs(length);
			if (length < 0.1) return;

			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(0, -length);
			ctx.stroke();

			switch(design) {
				case 0:
					const branches0 = [[0.25, 0.5], [0.45, 0.7], [0.65, 0.55], [0.85, 0.35]];
					branches0.forEach(([pos, len]) => {
						const y = -length * pos;
						const bLen = Math.max(0.1, length * len * 0.4);
						ctx.beginPath();
						ctx.moveTo(0, y);
						ctx.lineTo(-bLen, y - bLen * 0.5);
						ctx.moveTo(0, y);
						ctx.lineTo(bLen, y - bLen * 0.5);
						ctx.stroke();
						const subLen = Math.max(0.1, bLen * 0.4);
						ctx.beginPath();
						ctx.moveTo(-bLen * 0.5, y - bLen * 0.25);
						ctx.lineTo(-bLen * 0.5 - subLen * 0.5, y - bLen * 0.25 - subLen * 0.3);
						ctx.moveTo(bLen * 0.5, y - bLen * 0.25);
						ctx.lineTo(bLen * 0.5 + subLen * 0.5, y - bLen * 0.25 - subLen * 0.3);
						ctx.stroke();
					});
					break;
				case 1:
					for (let i = 0.15; i < 0.95; i += 0.05) {
						const y = -length * i;
						const bLen = Math.max(0.1, length * 0.25 * (1.1 - i * 0.5));
						ctx.beginPath();
						ctx.moveTo(0, y);
						ctx.lineTo(-bLen, y - bLen * 0.15);
						ctx.moveTo(0, y);
						ctx.lineTo(bLen, y - bLen * 0.15);
						ctx.stroke();
					}
					ctx.beginPath();
					ctx.arc(0, -length, Math.max(0.1, length * 0.03), 0, Math.PI * 2);
					ctx.fill();
					break;
				case 2:
					ctx.beginPath();
					ctx.moveTo(0, -length * 0.2);
					ctx.lineTo(-length * 0.12, -length * 0.25);
					ctx.lineTo(-length * 0.12, -length * 0.4);
					ctx.lineTo(0, -length * 0.45);
					ctx.lineTo(length * 0.12, -length * 0.4);
					ctx.lineTo(length * 0.12, -length * 0.25);
					ctx.closePath();
					ctx.stroke();
					for (let i = 0.5; i < 0.95; i += 0.1) {
						const y = -length * i;
						const bLen = Math.max(0.1, length * 0.15);
						ctx.beginPath();
						ctx.moveTo(0, y);
						ctx.lineTo(-bLen, y);
						ctx.moveTo(0, y);
						ctx.lineTo(bLen, y);
						ctx.stroke();
					}
					ctx.beginPath();
					ctx.rect(-length * 0.06, -length, Math.max(0.1, length * 0.12), Math.max(0.1, length * 0.12));
					ctx.stroke();
					break;
				case 3:
					for (let i = 0.1; i < 0.92; i += 0.04) {
						const y = -length * i;
						const bLen = Math.max(0.1, length * 0.18 * (1 - i * 0.3));
						ctx.beginPath();
						ctx.moveTo(0, y);
						ctx.lineTo(-bLen, y - bLen * 0.1);
						ctx.moveTo(0, y);
						ctx.lineTo(bLen, y - bLen * 0.1);
						ctx.stroke();
					}
					break;
				case 4:
					[[0.35, 0.35], [0.55, 0.45], [0.75, 0.35]].forEach(([pos, len]) => {
						const y = -length * pos;
						const bLen = Math.max(0.1, length * len);
						ctx.beginPath();
						ctx.moveTo(0, y);
						ctx.lineTo(-bLen, y - bLen * 0.4);
						ctx.lineTo(-bLen - length * 0.05, y - bLen * 0.4);
						ctx.moveTo(0, y);
						ctx.lineTo(bLen, y - bLen * 0.4);
						ctx.lineTo(bLen + length * 0.05, y - bLen * 0.4);
						ctx.stroke();
					});
					ctx.beginPath();
					ctx.arc(0, -length, Math.max(0.1, length * 0.05), 0, Math.PI * 2);
					ctx.fill();
					break;
				default:
					for (let i = 0.3; i < 0.9; i += 0.2) {
						const y = -length * i;
						const bLen = Math.max(0.1, length * 0.2);
						ctx.beginPath();
						ctx.moveTo(0, y);
						ctx.lineTo(-bLen, y - bLen * 0.3);
						ctx.moveTo(0, y);
						ctx.lineTo(bLen, y - bLen * 0.3);
						ctx.stroke();
					}
					break;
			}
		}

		createSnowflake(size, design) {
			const padding = 2;
			const offscreen = document.createElement('canvas');
			offscreen.width = size + padding * 2;
			offscreen.height = size + padding * 2;
			const offCtx = offscreen.getContext('2d');

			offCtx.translate(offscreen.width / 2, offscreen.height / 2);
			offCtx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
			offCtx.fillStyle = 'rgba(255, 255, 255, 0.9)';
			offCtx.lineWidth = Math.max(0.3, size / 18);
			offCtx.lineCap = 'round';
			offCtx.lineJoin = 'round';

			const armLength = size / 2 - 2;

			for (let i = 0; i < 6; i++) {
				offCtx.save();
				offCtx.rotate((Math.PI * 2 / 6) * i);
				this.drawArm(offCtx, armLength, design);
				offCtx.restore();
			}

			offCtx.beginPath();
			for (let i = 0; i < 6; i++) {
				const angle = (Math.PI * 2 / 6) * i - Math.PI / 2;
				const r = size * 0.06;
				const x = Math.cos(angle) * r;
				const y = Math.sin(angle) * r;
				if (i === 0) offCtx.moveTo(x, y);
				else offCtx.lineTo(x, y);
			}
			offCtx.closePath();
			offCtx.stroke();

			return offscreen;
		}

		rebuildSnowflakeCache() {
			this.snowflakeCache = [];
			for (let d = 0; d < this.designs; d++) {
				const designCache = [];
				for (let s = 0; s < this.sizes.length; s++) {
					designCache.push(this.createSnowflake(this.sizes[s], d));
				}
				this.snowflakeCache.push(designCache);
			}
			if (this.gl) this.gl.setSprites(this.snowflakeCache);
		}

		updateSizes() {
			this.sizes = [
				this.getSnowParam('snowflakeSize1', 5.32, 5.32)[0],
				this.getSnowParam('snowflakeSize2', 7.99, 7.99)[0],
				this.getSnowParam('snowflakeSize3', 10.65, 10.65)[0],
				this.getSnowParam('snowflakeSize4', 13.31, 13.31)[0],
				this.getSnowParam('snowflakeSize5', 15.97, 15.97)[0]
			];
			this.rebuildSnowflakeCache();
		}

		// ========== STARS ==========
		createConstellationStars() {
			if (!this.isDarkTheme) return [];

			const stars = [];
			const scale = Math.min(this.W, this.H);

			const beltBaseX = this.W * 0.55;
			const beltBaseY = this.H * 0.4;
			const beltSpacing = scale * 0.08;
			stars.push(new Star(beltBaseX - beltSpacing, beltBaseY - beltSpacing * 0.3, 0.8, 0.5, 'white', this));
			stars.push(new Star(beltBaseX, beltBaseY, 1.0, 0.6, 'white', this));
			stars.push(new Star(beltBaseX + beltSpacing, beltBaseY + beltSpacing * 0.3, 0.8, 0.5, 'white', this));

			const orionBaseX = this.W * 0.55;
			const orionBaseY = this.H * 0.4;
			const orionScale = scale * 0.15;
			stars.push(new Star(orionBaseX - orionScale * 0.35, orionBaseY - orionScale * 0.7, 1.2, 0.6, 'red', this));
			stars.push(new Star(orionBaseX + orionScale * 0.25, orionBaseY - orionScale * 0.5, 0.9, 0.5, 'white', this));
			stars.push(new Star(orionBaseX + orionScale * 0.3, orionBaseY + orionScale * 0.5, 1.0, 0.55, 'white', this));
			stars.push(new Star(orionBaseX - orionScale * 0.15, orionBaseY + orionScale * 0.4, 0.8, 0.45, 'white', this));

			const p_totalStars = this.getSnowParam('totalStars', 2500, 2500);
			const p_starSize = this.getSnowParam('starSize', 0.4, 0.8);
			const p_starBrightness = this.getSnowParam('starBrightness', 0.5, 0.8);
			const starCount = Math.floor(p_totalStars[0]);
			for (let i = 0; i < starCount; i++) {
				const x = this.randomRange(0, this.W);
				const y = this.randomRange(0, this.H);
				const size = this.randomRange(p_starSize[0], p_starSize[1]);
				const brightness = this.randomRange(p_starBrightness[0], p_starBrightness[1]);
				stars.push(new Star(x, y, size, brightness, 'white', this));
			}

			return stars;
		}

		initStars() {
			this.stars = this.createConstellationStars();
			this.renderStarsToCache();
		}

		reinitStars() {
			if (!this.isDarkTheme) {
				this.stars = [];
				this.starsCanvas = null;
				return;
			}

			const p_totalStars = this.getSnowParam('totalStars', 2500, 2500);
			const p_starSize = this.getSnowParam('starSize', 0.4, 0.8);
			const p_starBrightness = this.getSnowParam('starBrightness', 0.5, 0.8);
			const newTotal = Math.floor(p_totalStars[0]);
			const currentCount = this.stars.length;

			if (newTotal > currentCount) {
				for (let i = 0; i < newTotal - currentCount; i++) {
					const x = this.randomRange(0, this.W);
					const y = this.randomRange(0, this.H);
					const size = this.randomRange(p_starSize[0], p_starSize[1]);
					const brightness = this.randomRange(p_starBrightness[0], p_starBrightness[1]);
					this.stars.push(new Star(x, y, size, brightness, 'white', this));
				}
			} else if (newTotal < currentCount) {
				this.stars.length = newTotal;
			}

			this.renderStarsToCache();
		}

		reinitStarsBlinkParams() {
			const p_blinkPhase = this.getSnowParam('starBlinkPhase', 0, Math.PI * 2);
			const p_blinkSpeed = this.getSnowParam('starBlinkSpeed', 0.02, 0.05);
			for (let i = 0; i < this.stars.length; i++) {
				this.stars[i].blinkPhase = this.randomRange(p_blinkPhase[0], p_blinkPhase[1]);
				this.stars[i].blinkSpeed = this.randomRange(p_blinkSpeed[0], p_blinkSpeed[1]);
			}
		}

		updateStarAppearance() {
			const p_starSize = this.getSnowParam('starSize', 0.4, 0.8);
			const p_starBrightness = this.getSnowParam('starBrightness', 0.5, 0.8);

			for (let i = 0; i < this.stars.length; i++) {
				this.stars[i].size = this.randomRange(p_starSize[0], p_starSize[1]);
				this.stars[i].baseBrightness = this.randomRange(p_starBrightness[0], p_starBrightness[1]);
				this.stars[i].minOpacity = this.stars[i].baseBrightness * 0.6;
				this.stars[i].maxOpacity = this.stars[i].baseBrightness;
			}

			this.renderStarsToCache();
		}

		renderStarsToCache() {
			if (!this.isDarkTheme) {
				this.starsCanvas = null;
				return;
			}

			if (!this.starsCanvas) {
				this.starsCanvas = document.createElement('canvas');
				this.starsCtx = this.starsCanvas.getContext('2d');
			}

			this.starsCanvas.width = this.W;
			this.starsCanvas.height = this.H;

			this.starsCtx.clearRect(0, 0, this.W, this.H);
			for (let i = 0; i < this.stars.length; i++) {
				const star = this.stars[i];
				this.starsCtx.globalAlpha = star.baseBrightness;

				if (star.size > 1.0) {
					this.starsCtx.fillStyle = `rgba(255, 255, 255, ${star.baseBrightness * 0.25})`;
					this.starsCtx.beginPath();
					this.starsCtx.arc(star.x, star.y, star.size * 1.8, 0, Math.PI * 2);
					this.starsCtx.fill();
				}

				this.starsCtx.fillStyle = star.color === 'red' ? `rgba(255, 140, 0, ${star.baseBrightness})` : `rgba(255, 255, 255, ${star.baseBrightness})`;
				this.starsCtx.beginPath();
				this.starsCtx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
				this.starsCtx.fill();
			}
			this.starsCtx.globalAlpha = 1.0;
		}

		// ========== SNOWFLAKES ==========
		updateSnowflakeCount() {
			// New here. The scene used to keep thousands of snowflakes (2,673 on a desktop, growing to five times that
			// with the pile at the bottom). Now it counts the ones on the canvas, which is snowflakes.length: one that
			// falls out at the bottom leaves the count, a new one coming in at the top joins it, and the count stays
			// between the two numbers of the "Count" setting.
			const p_count = this.getSnowParam('snowflakeCount', 50, 100);
			this.minSnowflakes = Math.max(0, Math.floor(Math.min(p_count[0], p_count[1])));
			this.maxSnowflakes = Math.max(this.minSnowflakes, Math.floor(Math.max(p_count[0], p_count[1])));
			const newTotal = this.maxSnowflakes;
			this.total = newTotal;
			const currentCount = this.snowflakes.length;

			if (newTotal > currentCount) {
				for (let i = 0; i < newTotal - currentCount; i++) {
					this.snowflakes.push(new Snowflake(this, false, 0, 0));
				}
			} else if (newTotal < currentCount) {
				this.snowflakes.length = newTotal;
			}
		}

		reinitSnowflakes() {
			this.snowflakes = [];
			this.updateSnowflakeCount();
			for (let i = 0; i < this.snowflakes.length; i++) {
				this.snowflakes[i].reset(true, i, this.total);
			}
			// New here: during the opening the sky starts empty; the snow comes in from the top.
			if (this.introTime() < INTRO.bodyStart + INTRO.snowRamp) this.snowflakes = [];
		}

		spawnNewSnowflakes(count) {
			for (let i = 0; i < count; i++) {
				const newFlake = new Snowflake(this, false, 0, 0);
				this.snowflakes.push(newFlake);
			}
		}

		maintainConstantSnowfall() {
			// Out of the canvas: off the count.
			let left = 0;
			for (let i = this.snowflakes.length - 1; i >= 0; i--) {
				if (this.snowflakes[i].gone) {
					this.snowflakes.splice(i, 1);
					left++;
				}
			}
			// New here: how the snow comes. The snowfall has a count it is heading for, which swells and thins by
			// itself between the minimum and the maximum of the "Count" setting, and each frame a small share of the
			// snowflakes still missing comes in at the top: never a thick band at once. In the opening that share
			// starts at nothing and grows, slowly at first.
			// Two slow waves of different length, so the swell does not repeat itself; 0.25 to 0.85.
			const seconds = performance.now() / 1000;
			const swell = 0.55 + 0.2 * Math.sin(seconds / 19 * Math.PI * 2) + 0.1 * Math.sin(seconds / 6.7 * Math.PI * 2);
			const wanted = this.minSnowflakes + (this.maxSnowflakes - this.minSnowflakes) * swell;
			const started = Math.min(1, Math.max(0, (this.introTime() - this.bodyStartTime()) / INTRO.snowRamp));
			// No gaps: a snowflake that leaves is followed by a new one at once (a little less than one while the
			// snowfall thins, never less than 0.7), so the snow keeps coming evenly whatever the swell does.
			const replaced = left * Math.min(1, Math.max(0.7, wanted / Math.max(1, this.snowflakes.length + left)));
			this.snowDue += (replaced + Math.max(0, wanted - this.snowflakes.length) * 0.02) * started * started;
			const coming = Math.min(Math.floor(this.snowDue), this.maxSnowflakes - this.snowflakes.length);
			this.snowDue -= Math.floor(this.snowDue);
			if (coming > 0) this.spawnNewSnowflakes(coming);
		}

		// ========== WIND ==========
		triggerWind() {
			if (this.stopped) return;
			if (this.isWindy) return;

			this.isWindy = true;
			const p_windStrength = this.getSnowParam('windStrength', 0.3, 0.8);
			const p_windDuration = this.getSnowParam('windDuration', 3000, 6000);

			const direction = Math.random() > 0.5 ? 1 : -1;
			const strength = this.randomRange(p_windStrength[0], p_windStrength[1]);
			const duration = this.randomRange(p_windDuration[0], p_windDuration[1]);

			this.globalWindTarget = direction * strength;

			setTimeout(() => {
				this.globalWindTarget = 0;
				this.isWindy = false;
				this.scheduleWind();
			}, duration);
		}

		scheduleWind() {
			const p_windInterval = this.getSnowParam('windInterval', 5000, 10000);
			const nextWind = this.randomRange(p_windInterval[0], p_windInterval[1]);
			setTimeout(() => this.triggerWind(), nextWind);
		}

		// ========== BACKGROUND DRAWING ==========
		drawBackground() {
			if (this.isDarkTheme) {
				this.drawDarkBackground();
			} else {
				this.drawLightBackground();
			}
		}

		drawLightBackground() {
			this.ctx.clearRect(0, 0, this.W, this.H);

			const skyGradient = this.ctx.createLinearGradient(0, 0, 0, this.H);
			skyGradient.addColorStop(0, '#4A7FA8');
			skyGradient.addColorStop(0.3, '#5F95B8');
			skyGradient.addColorStop(0.6, '#6FA5C4');
			skyGradient.addColorStop(0.9, '#7FB3D0');
			skyGradient.addColorStop(1, '#8FBFD8');

			this.ctx.fillStyle = skyGradient;
			this.ctx.fillRect(0, 0, this.W, this.H);

			const winterLightGradient = this.ctx.createLinearGradient(0, 0, 0, this.H * 0.4);
			winterLightGradient.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
			winterLightGradient.addColorStop(0.3, 'rgba(200, 230, 255, 0.08)');
			winterLightGradient.addColorStop(0.6, 'rgba(173, 216, 230, 0.06)');
			winterLightGradient.addColorStop(1, 'transparent');

			this.ctx.fillStyle = winterLightGradient;
			this.ctx.fillRect(0, 0, this.W, this.H * 0.4);

			const sunVisible = this.getSnowParamBool('sunVisible', true);
			if (sunVisible) {
				this.drawSun();
			}

			this.ctx.globalAlpha = 1.0;
		}

		drawDarkBackground() {
			this.ctx.clearRect(0, 0, this.W, this.H);
			this.ctx.fillStyle = '#050608';
			this.ctx.fillRect(0, 0, this.W, this.H);

			const moonVisible = this.getSnowParamBool('moonVisible', true);
			if (moonVisible) {
				this.drawMoon();
			}

			this.ctx.globalAlpha = 1.0;
		}

		drawSun() {
			if (this.skipBody) return;
			const p_sunPosX = this.getSnowParam('sunPosX', 0, 0);
			const p_sunPosY = this.getSnowParam('sunPosY', 0, 0);
			const p_sunRadius = this.getSnowParam('sunRadius', 40, 40);
			const sunX = this.W * 0.75 + 80 + p_sunPosX[0];
			const sunY = this.H * 0.25 + 50 + p_sunPosY[0];
			const sunRadius = p_sunRadius[0];

			// Get glow parameters
			const p_glowCoef = this.getSnowParam('sunGlowCoefficient', 1.0, 1.0)[0];
			const p_glowInnerR = this.getSnowParam('sunGlowInnerR', 1.0, 1.0)[0];
			const p_glowOuterR = this.getSnowParam('sunGlowOuterR', 1.0, 1.0)[0];
			const p_glowAlpha = this.getSnowParam('sunGlowAlpha', 1.0, 1.0)[0];
			const p_glowColor1 = this.getSnowParam('sunGlowColor1', '#fffffe', '#fffffe')[0];
			const p_glowColor2 = this.getSnowParam('sunGlowColor2', '#fffcf5', '#fffcf5')[0];
			const p_glowColor3 = this.getSnowParam('sunGlowColor3', '#fff8e1', '#fff8e1')[0];

			this.ctx.globalCompositeOperation = 'screen';

			// 10 glow layers with parametrized values
			for (let layer = 1; layer <= 10; layer++) {
				const innerR = sunRadius * (layer * 0.15 * p_glowInnerR) * p_glowCoef;
				const outerR = sunRadius * (layer * 3 + 2) * p_glowOuterR * p_glowCoef;
				const baseAlpha = (0.4 - layer * 0.035) * p_glowAlpha * p_glowCoef;

				const glow = this.ctx.createRadialGradient(sunX, sunY, innerR, sunX, sunY, outerR);

				const color = layer <= 3 ? p_glowColor1 : (layer <= 6 ? p_glowColor2 : p_glowColor3);
				glow.addColorStop(0, this.hexToRgba(color, Math.max(0.01, baseAlpha)));
				glow.addColorStop(0.5, this.hexToRgba(color, Math.max(0.005, baseAlpha * 0.5)));
				glow.addColorStop(1, 'transparent');

				this.ctx.fillStyle = glow;
				this.ctx.beginPath();
				this.ctx.arc(sunX, sunY, outerR, 0, Math.PI * 2);
				this.ctx.fill();
			}

			this.ctx.globalCompositeOperation = 'source-over';

			this.ctx.globalAlpha = 1.0;
			const sunGradient = this.ctx.createRadialGradient(sunX - sunRadius * 0.15, sunY - sunRadius * 0.15, 0, sunX, sunY, sunRadius);
			sunGradient.addColorStop(0, '#FFFFFF');
			sunGradient.addColorStop(0.3, '#FFFEF5');
			sunGradient.addColorStop(0.6, '#FFF8E1');
			sunGradient.addColorStop(0.9, '#FFE082');
			sunGradient.addColorStop(1, '#FFCC80');

			this.ctx.fillStyle = sunGradient;
			this.ctx.beginPath();
			this.ctx.arc(sunX, sunY, sunRadius, 0, Math.PI * 2);
			this.ctx.fill();

			const sunCapVisible = this.getSnowParamBool('sunCapVisible', true);
			const sunGlassesVisible = this.getSnowParamBool('sunGlassesVisible', true);

			if (sunCapVisible) {
				const hatParams = {
					posX: this.getSnowParam('sunHatPosX', 0, 0)[0],
					posY: this.getSnowParam('sunHatPosY', 0.7, 0.7)[0],
					color1: this.getSnowParam('sunHatColor1', '#cc1111', '#cc1111')[0],
					color2: this.getSnowParam('sunHatColor2', '#aa1515', '#aa1515')[0],
					sparkle: this.getSnowParamBool('sunHatTasselSparkle', true),
					sparkleIntensity: this.getSnowParam('sunHatTasselSparkleIntensity', 0.8, 0.8)[0],
					sparkleSpeed: this.getSnowParam('sunHatTasselSparkleSpeed', 0.1, 0.1)[0]
				};
				this.drawSantaHat(sunX, sunY, sunRadius, hatParams);
			}

			// New here: the sun itself twinkles too, with the hat's sparkle switch and settings.
			if (this.getSnowParamBool('sunHatTasselSparkle', true)) {
				this.drawSparkles({ x: sunX, y: sunY, spreadX: sunRadius * 0.95, spreadY: sunRadius * 0.95, count: 6, size: sunRadius * 0.14, seed: 3 },
					this.getSnowParam('sunHatTasselSparkleIntensity', 0.8, 0.8)[0], this.getSnowParam('sunHatTasselSparkleSpeed', 0.1, 0.1)[0]);
			}

			if (sunGlassesVisible) {
				const glassParams = {
					posX: this.getSnowParam('sunGlassPosX', 0, 0)[0],
					posY: this.getSnowParam('sunGlassPosY', 0, 0)[0],
					radiusMult: this.getSnowParam('sunGlassRadiusMult', 0.42, 0.42)[0],
					yMult: this.getSnowParam('sunGlassYMult', 0.18, 0.18)[0],
					spacingMult: this.getSnowParam('sunGlassSpacingMult', 0.45, 0.45)[0],
					segments: this.getSnowParam('sunGlassSegments', 22, 22)[0],
					innerMult: this.getSnowParam('sunGlassInnerMult', 0.75, 0.75)[0],
					goldRingMult: this.getSnowParam('sunGlassGoldRingMult', 0.5, 0.5)[0],
					lensMult: this.getSnowParam('sunGlassLensMult', 0.7, 0.7)[0],
					shadowX: this.getSnowParam('sunGlassShadowX', 3, 3)[0],
					shadowY: this.getSnowParam('sunGlassShadowY', 3, 3)[0],
					bridgeWidthMult: this.getSnowParam('sunGlassBridgeWidthMult', 0.09, 0.09)[0],
					templeWidthMult: this.getSnowParam('sunGlassTempleWidthMult', 0.07, 0.07)[0],
					templeLeftStartX: this.getSnowParam('sunGlassTempleLeftStartX', 0.6, 0.6)[0],
					templeLeftStartY: this.getSnowParam('sunGlassTempleLeftStartY', 0, 0)[0],
					templeLeftEndX: this.getSnowParam('sunGlassTempleLeftEndX', 0.98, 0.98)[0],
					templeLeftEndY: this.getSnowParam('sunGlassTempleLeftEndY', 0.12, 0.12)[0],
					templeRightStartX: this.getSnowParam('sunGlassTempleRightStartX', 0.6, 0.6)[0],
					templeRightStartY: this.getSnowParam('sunGlassTempleRightStartY', 0, 0)[0],
					templeRightEndX: this.getSnowParam('sunGlassTempleRightEndX', 0.98, 0.98)[0],
					templeRightEndY: this.getSnowParam('sunGlassTempleRightEndY', 0.12, 0.12)[0],
					leftColor1: this.getSnowParam('sunGlassLeftColor1', '#cc0000', '#cc0000')[0],
					leftColor2: this.getSnowParam('sunGlassLeftColor2', '#8b0000', '#8b0000')[0],
					rightColor1: this.getSnowParam('sunGlassRightColor1', '#006400', '#006400')[0],
					rightColor2: this.getSnowParam('sunGlassRightColor2', '#003300', '#003300')[0]
				};
				this.drawRouletteGlasses(sunX, sunY, sunRadius, glassParams);
			}
		}

		drawMoon() {
			if (this.skipBody) return;
			const p_moonPosX = this.getSnowParam('moonPosX', 0, 0);
			const p_moonPosY = this.getSnowParam('moonPosY', 0, 0);
			const p_moonRadius = this.getSnowParam('moonRadius', 40, 40);
			const moonX = this.W * 0.75 + 80 + p_moonPosX[0];
			const moonY = this.H * 0.25 + 50 + p_moonPosY[0];
			const moonRadius = p_moonRadius[0];
			const glowSize = moonRadius * 3;

			// Get glow parameters
			const p_glowColor = this.getSnowParam('moonGlowColor', '#ffffff', '#ffffff')[0];
			const p_glowIntensity = this.getSnowParam('moonGlowIntensity', 0.3, 0.3)[0];
			const p_glowInnerRadiusMult = this.getSnowParam('moonGlowInnerRadiusMult', 1.5, 1.5)[0];

			const moonOuterGlow = this.ctx.createRadialGradient(moonX, moonY, moonRadius, moonX, moonY, glowSize);
			moonOuterGlow.addColorStop(0, this.hexToRgba(p_glowColor, p_glowIntensity));
			moonOuterGlow.addColorStop(0.4, this.hexToRgba(p_glowColor, p_glowIntensity * 0.5));
			moonOuterGlow.addColorStop(0.7, this.hexToRgba(p_glowColor, p_glowIntensity * 0.17));
			moonOuterGlow.addColorStop(1, 'transparent');

			this.ctx.fillStyle = moonOuterGlow;
			this.ctx.beginPath();
			this.ctx.arc(moonX, moonY, glowSize, 0, Math.PI * 2);
			this.ctx.fill();

			const moonInnerGlow = this.ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, moonRadius * p_glowInnerRadiusMult);
			moonInnerGlow.addColorStop(0, this.hexToRgba(p_glowColor, p_glowIntensity * 2));
			moonInnerGlow.addColorStop(0.6, this.hexToRgba(p_glowColor, p_glowIntensity));
			moonInnerGlow.addColorStop(1, 'transparent');

			this.ctx.fillStyle = moonInnerGlow;
			this.ctx.beginPath();
			this.ctx.arc(moonX, moonY, moonRadius * p_glowInnerRadiusMult, 0, Math.PI * 2);
			this.ctx.fill();

			const moonGradient = this.ctx.createRadialGradient(moonX - moonRadius * 0.3, moonY - moonRadius * 0.3, 0, moonX, moonY, moonRadius);
			moonGradient.addColorStop(0, '#ffffff');
			moonGradient.addColorStop(0.2, '#f8f8f8');
			moonGradient.addColorStop(0.5, '#f0f0f0');
			moonGradient.addColorStop(0.8, '#e8e8e8');
			moonGradient.addColorStop(1, '#e0e0e0');

			this.ctx.globalAlpha = 1.0;
			this.ctx.fillStyle = moonGradient;
			this.ctx.beginPath();
			this.ctx.arc(moonX, moonY, moonRadius, 0, Math.PI * 2);
			this.ctx.fill();

			this.drawMoonCraters(moonX, moonY, moonRadius);

			const moonCapVisible = this.getSnowParamBool('moonCapVisible', true);
			const moonGlassesVisible = this.getSnowParamBool('moonGlassesVisible', true);

			if (moonCapVisible) {
				const hatParams = {
					posX: this.getSnowParam('moonHatPosX', 0, 0)[0],
					posY: this.getSnowParam('moonHatPosY', 0.7, 0.7)[0],
					color1: this.getSnowParam('moonHatColor1', '#cc1111', '#cc1111')[0],
					color2: this.getSnowParam('moonHatColor2', '#aa1515', '#aa1515')[0],
					sparkle: this.getSnowParamBool('moonHatTasselSparkle', true),
					sparkleIntensity: this.getSnowParam('moonHatTasselSparkleIntensity', 0.8, 0.8)[0],
					sparkleSpeed: this.getSnowParam('moonHatTasselSparkleSpeed', 0.1, 0.1)[0]
				};
				this.drawSantaHat(moonX, moonY, moonRadius, hatParams);
			}

			// New here: the moon itself twinkles too, with the hat's sparkle switch and settings.
			if (this.getSnowParamBool('moonHatTasselSparkle', true)) {
				this.drawSparkles({ x: moonX, y: moonY, spreadX: moonRadius * 0.95, spreadY: moonRadius * 0.95, count: 6, size: moonRadius * 0.14, seed: 3 },
					this.getSnowParam('moonHatTasselSparkleIntensity', 0.8, 0.8)[0], this.getSnowParam('moonHatTasselSparkleSpeed', 0.1, 0.1)[0]);
			}

			if (moonGlassesVisible) {
				const glassParams = {
					posX: this.getSnowParam('moonGlassPosX', 0, 0)[0],
					posY: this.getSnowParam('moonGlassPosY', 0, 0)[0],
					radiusMult: this.getSnowParam('moonGlassRadiusMult', 0.42, 0.42)[0],
					yMult: this.getSnowParam('moonGlassYMult', 0.18, 0.18)[0],
					spacingMult: this.getSnowParam('moonGlassSpacingMult', 0.45, 0.45)[0],
					segments: this.getSnowParam('moonGlassSegments', 22, 22)[0],
					innerMult: this.getSnowParam('moonGlassInnerMult', 0.75, 0.75)[0],
					goldRingMult: this.getSnowParam('moonGlassGoldRingMult', 0.5, 0.5)[0],
					lensMult: this.getSnowParam('moonGlassLensMult', 0.7, 0.7)[0],
					shadowX: this.getSnowParam('moonGlassShadowX', 4, 4)[0],
					shadowY: this.getSnowParam('moonGlassShadowY', 4, 4)[0],
					bridgeWidthMult: this.getSnowParam('moonGlassBridgeWidthMult', 0.09, 0.09)[0],
					templeWidthMult: this.getSnowParam('moonGlassTempleWidthMult', 0.07, 0.07)[0],
					templeLeftStartX: this.getSnowParam('moonGlassTempleLeftStartX', 0.6, 0.6)[0],
					templeLeftStartY: this.getSnowParam('moonGlassTempleLeftStartY', 0, 0)[0],
					templeLeftEndX: this.getSnowParam('moonGlassTempleLeftEndX', 0.98, 0.98)[0],
					templeLeftEndY: this.getSnowParam('moonGlassTempleLeftEndY', 0.12, 0.12)[0],
					templeRightStartX: this.getSnowParam('moonGlassTempleRightStartX', 0.6, 0.6)[0],
					templeRightStartY: this.getSnowParam('moonGlassTempleRightStartY', 0, 0)[0],
					templeRightEndX: this.getSnowParam('moonGlassTempleRightEndX', 0.98, 0.98)[0],
					templeRightEndY: this.getSnowParam('moonGlassTempleRightEndY', 0.12, 0.12)[0],
					leftColor1: this.getSnowParam('moonGlassLeftColor1', '#cc0000', '#cc0000')[0],
					leftColor2: this.getSnowParam('moonGlassLeftColor2', '#8b0000', '#8b0000')[0],
					rightColor1: this.getSnowParam('moonGlassRightColor1', '#006400', '#006400')[0],
					rightColor2: this.getSnowParam('moonGlassRightColor2', '#003300', '#003300')[0]
				};
				this.drawRouletteGlasses(moonX, moonY, moonRadius, glassParams);
			}
		}

		drawMoonCraters(moonX, moonY, moonRadius) {
			const p_cratersColor = this.getSnowParam('moonCratersColor', '#c8c8c8', '#c8c8c8')[0];
			const p_cratersOpacity = this.getSnowParam('moonCratersOpacity', 0.7, 0.7)[0];

			// Helper to convert hex to rgba
			const hexToRgba = (hex, alpha) => {
				const r = parseInt(hex.slice(1, 3), 16);
				const g = parseInt(hex.slice(3, 5), 16);
				const b = parseInt(hex.slice(5, 7), 16);
				return `rgba(${r}, ${g}, ${b}, ${alpha})`;
			};

			const largeCraters = [
				{x: moonX - moonRadius * 0.4, y: moonY - moonRadius * 0.2, size: moonRadius * 0.18, depth: 0.3},
				{x: moonX + moonRadius * 0.35, y: moonY + moonRadius * 0.3, size: moonRadius * 0.15, depth: 0.25},
				{x: moonX - moonRadius * 0.15, y: moonY + moonRadius * 0.45, size: moonRadius * 0.12, depth: 0.2},
			];

			this.ctx.globalAlpha = 1.0;
			largeCraters.forEach(crater => {
				this.ctx.fillStyle = hexToRgba(p_cratersColor, (0.4 + crater.depth) * p_cratersOpacity);
				this.ctx.beginPath();
				this.ctx.arc(crater.x, crater.y, crater.size, 0, Math.PI * 2);
				this.ctx.fill();
			});

			this.ctx.fillStyle = hexToRgba('#ffffff', 0.5 * p_cratersOpacity);
			this.ctx.beginPath();
			this.ctx.arc(moonX - moonRadius * 0.2, moonY - moonRadius * 0.2, moonRadius * 0.3, 0, Math.PI * 2);
			this.ctx.fill();
		}

		// New here: twinkles. Each one comes up at a place of its own, shines as a four-pointed star with a warm glow,
		// fades, and comes up again somewhere else. `area`: centre, spread (an ellipse), how many, their size, a seed.
		drawSparkles(area, intensity, speed) {
			const ctx = this.ctx;
			const noise = (n) => {
				const value = Math.sin(n * 91.7) * 43758.5453;
				return value - Math.floor(value);
			};
			const time = performance.now() / 1000 * Math.max(0.1, speed) * 0.6;
			ctx.save();
			ctx.shadowColor = '#ffe9a8';
			for (let i = 0; i < area.count; i++) {
				const life = time + noise(area.seed * 100 + i) * 7;
				const round = Math.floor(life) * 13 + area.seed * 100 + i; // a new place every time it comes up
				const glow = Math.sin((life % 1) * Math.PI) ** 2; // 0 → 1 → 0
				const angle = noise(round) * Math.PI * 2;
				const dist = Math.sqrt(noise(round + 0.5));
				const size = area.size * (0.5 + noise(round + 0.25) * 0.5) * glow;
				if (size < 0.5) continue;
				ctx.save();
				ctx.translate(area.x + Math.cos(angle) * dist * area.spreadX, area.y + Math.sin(angle) * dist * area.spreadY);
				ctx.rotate(life * 0.8);
				ctx.globalAlpha = Math.min(1, glow * intensity);
				ctx.shadowBlur = size * 1.5;
				ctx.fillStyle = '#ffffff';
				ctx.beginPath();
				for (let point = 0; point < 8; point++) {
					const reach = point % 2 === 0 ? size : size * 0.22;
					ctx.lineTo(Math.cos(point * Math.PI / 4) * reach, Math.sin(point * Math.PI / 4) * reach);
				}
				ctx.closePath();
				ctx.fill();
				ctx.restore();
			}
			ctx.restore();
		}

		drawSantaHat(cx, cy, radius, params) {
			const { posX, posY, color1, color2, sparkle, sparkleIntensity, sparkleSpeed } = params;

			const darkenColor = (hex, factor) => {
				const r = Math.floor(parseInt(hex.slice(1, 3), 16) * factor);
				const g = Math.floor(parseInt(hex.slice(3, 5), 16) * factor);
				const b = Math.floor(parseInt(hex.slice(5, 7), 16) * factor);
				return `rgb(${r}, ${g}, ${b})`;
			};

			const lightenColor = (hex, factor) => {
				const r = Math.min(255, Math.floor(parseInt(hex.slice(1, 3), 16) + (255 - parseInt(hex.slice(1, 3), 16)) * factor));
				const g = Math.min(255, Math.floor(parseInt(hex.slice(3, 5), 16) + (255 - parseInt(hex.slice(3, 5), 16)) * factor));
				const b = Math.min(255, Math.floor(parseInt(hex.slice(5, 7), 16) + (255 - parseInt(hex.slice(5, 7), 16)) * factor));
				return `rgb(${r}, ${g}, ${b})`;
			};

			// New here: the hat is redrawn. Same place, size, colours and sparkles as before; the shape now has a
			// folded tip that hangs to the pom-pom, the cloth is shaded like velvet, and the trim and the pom-pom
			// are fluffy (many soft tufts) instead of a flat bar and a ball.
			const ctx = this.ctx;
			ctx.save();
			ctx.translate(cx + radius * posX, cy - radius * posY);
			ctx.scale(0.82, 0.82); // a little smaller than it was, around the middle of its trim

			const hatWidth = radius * 2.2;
			const hatHeight = radius * 1.5;
			const furHeight = radius * 0.35;
			const furWidth = hatWidth * 0.55;
			const pomX = -hatWidth * 0.5;
			const pomY = -hatHeight * 0.35;
			const pomR = radius * 0.25;
			// The same "random" number for the same tuft in every frame, so the fur does not flicker; 0 to 1.
			const tuftNoise = (n) => {
				const value = Math.sin(n * 127.1) * 43758.5453;
				return value - Math.floor(value);
			};
			// One tuft of fur: a soft ball, lit from the upper left.
			const tuft = (x, y, r, shade) => {
				const grad = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
				grad.addColorStop(0, '#ffffff');
				grad.addColorStop(0.55, shade ? '#e9edf4' : '#f6f8fb');
				grad.addColorStop(1, shade ? '#c9d1de' : '#dde3ec');
				ctx.fillStyle = grad;
				ctx.beginPath();
				ctx.arc(x, y, r, 0, Math.PI * 2);
				ctx.fill();
			};

			// The shadow the hat throws on the face below it.
			ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
			ctx.beginPath();
			ctx.ellipse(0, furHeight * 1.05, furWidth * 0.92, furHeight * 0.42, 0, 0, Math.PI * 2);
			ctx.fill();

			// The cloth: up the right side to the crown, over the fold, down to the tip at the pom-pom, back under
			// the fold and down the left side.
			const cloth = new Path2D();
			cloth.moveTo(hatWidth * 0.47, 0);
			cloth.bezierCurveTo(hatWidth * 0.5, -hatHeight * 0.45, hatWidth * 0.32, -hatHeight * 0.9, hatWidth * 0.02, -hatHeight * 0.98);
			cloth.bezierCurveTo(-hatWidth * 0.2, -hatHeight * 1.04, -hatWidth * 0.43, -hatHeight * 0.82, pomX, pomY - pomR * 0.2);
			cloth.bezierCurveTo(-hatWidth * 0.45, -hatHeight * 0.5, -hatWidth * 0.37, -hatHeight * 0.6, -hatWidth * 0.3, -hatHeight * 0.56);
			cloth.bezierCurveTo(-hatWidth * 0.4, -hatHeight * 0.36, -hatWidth * 0.44, -hatHeight * 0.15, -hatWidth * 0.47, 0);
			cloth.closePath();

			const hatGrad = ctx.createLinearGradient(hatWidth * 0.4, -hatHeight * 0.9, -hatWidth * 0.4, 0);
			hatGrad.addColorStop(0, lightenColor(color1, 0.28));
			hatGrad.addColorStop(0.3, color1);
			hatGrad.addColorStop(0.7, color2);
			hatGrad.addColorStop(1, darkenColor(color2, 0.7));
			ctx.fillStyle = hatGrad;
			ctx.fill(cloth);

			ctx.save();
			ctx.clip(cloth);
			// A soft sheen where the light falls on the velvet.
			const sheen = ctx.createRadialGradient(hatWidth * 0.2, -hatHeight * 0.62, 0, hatWidth * 0.2, -hatHeight * 0.62, hatWidth * 0.34);
			sheen.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
			sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
			ctx.fillStyle = sheen;
			ctx.fillRect(-hatWidth, -hatHeight * 1.2, hatWidth * 2, hatHeight * 1.4);
			// The folds of the cloth: one under the hanging tip, two across the body.
			ctx.lineCap = 'round';
			ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
			ctx.lineWidth = radius * 0.07;
			ctx.beginPath();
			ctx.moveTo(-hatWidth * 0.3, -hatHeight * 0.56);
			ctx.bezierCurveTo(-hatWidth * 0.12, -hatHeight * 0.7, hatWidth * 0.08, -hatHeight * 0.62, hatWidth * 0.2, -hatHeight * 0.3);
			ctx.stroke();
			ctx.strokeStyle = 'rgba(0, 0, 0, 0.1)';
			ctx.lineWidth = radius * 0.05;
			ctx.beginPath();
			ctx.moveTo(-hatWidth * 0.34, -hatHeight * 0.3);
			ctx.bezierCurveTo(-hatWidth * 0.2, -hatHeight * 0.42, -hatWidth * 0.05, -hatHeight * 0.36, hatWidth * 0.04, -hatHeight * 0.14);
			ctx.stroke();
			// Darker where the cloth goes into the fur.
			const tuck = ctx.createLinearGradient(0, -hatHeight * 0.3, 0, 0);
			tuck.addColorStop(0, 'rgba(0, 0, 0, 0)');
			tuck.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
			ctx.fillStyle = tuck;
			ctx.fillRect(-hatWidth, -hatHeight * 0.3, hatWidth * 2, hatHeight * 0.3);
			ctx.restore();

			ctx.strokeStyle = darkenColor(color2, 0.55);
			ctx.lineWidth = Math.max(1, radius * 0.02);
			ctx.stroke(cloth);

			// The fur trim: a row of shaded tufts behind, a brighter row in front.
			const trimY = furHeight * 0.4;
			const tufts = 13;
			for (let row = 0; row < 2; row++) {
				// The front row sits in the gaps of the back row, so it has one tuft fewer.
				for (let i = 0; i < tufts - row; i++) {
					const x = -furWidth + (i + row * 0.5) / (tufts - 1) * furWidth * 2;
					const noise = tuftNoise(i + row * 31);
					tuft(x, trimY + (row ? -furHeight * 0.08 : furHeight * 0.14) + (noise - 0.5) * furHeight * 0.14, furHeight * (0.56 + noise * 0.16), row === 0);
				}
			}

			// The pom-pom: its shadow on the cloth, then a ring of tufts and one in the middle.
			ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
			ctx.beginPath();
			ctx.arc(pomX + pomR * 0.18, pomY + pomR * 0.22, pomR * 1.02, 0, Math.PI * 2);
			ctx.fill();
			for (let i = 0; i < 9; i++) {
				const angle = (i / 9) * Math.PI * 2;
				const noise = tuftNoise(i + 77);
				tuft(pomX + Math.cos(angle) * pomR * 0.55, pomY + Math.sin(angle) * pomR * 0.55, pomR * (0.52 + noise * 0.14), true);
			}
			tuft(pomX, pomY, pomR * 0.78, false);

			if (sparkle) {
				// On and around the pom-pom (they reach past it: white on white fur would not show), and a few on the cloth.
				this.drawSparkles({ x: pomX, y: pomY, spreadX: pomR * 1.7, spreadY: pomR * 1.7, count: 7, size: radius * 0.16, seed: 1 }, sparkleIntensity, sparkleSpeed);
				this.drawSparkles({ x: hatWidth * 0.05, y: -hatHeight * 0.5, spreadX: hatWidth * 0.3, spreadY: hatHeight * 0.3, count: 4, size: radius * 0.1, seed: 2 }, sparkleIntensity, sparkleSpeed);
			}

			this.ctx.restore();
		}

		drawRouletteGlasses(cx, cy, radius, params) {
			const {
				posX, posY, radiusMult, yMult, spacingMult, segments, innerMult,
				goldRingMult, lensMult, shadowX, shadowY,
				bridgeWidthMult, templeWidthMult,
				templeLeftStartX, templeLeftStartY, templeLeftEndX, templeLeftEndY,
				templeRightStartX, templeRightStartY, templeRightEndX, templeRightEndY,
				leftColor1, leftColor2, rightColor1, rightColor2
			} = params;

			this.ctx.globalAlpha = 1.0;

			const glassRadius = radius * radiusMult;
			const glassY = cy - radius * yMult + radius * posY;
			const glassSpacing = radius * spacingMult;
			const leftGlassX = cx - glassSpacing + radius * posX;
			const rightGlassX = cx + glassSpacing + radius * posX;

			const drawChip = (chipX, chipY, chipRadius, color1, color2) => {
				this.ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
				this.ctx.beginPath();
				this.ctx.arc(chipX + shadowX, chipY + shadowY, chipRadius, 0, Math.PI * 2);
				this.ctx.fill();

				const chipGrad = this.ctx.createRadialGradient(chipX - chipRadius * 0.3, chipY - chipRadius * 0.3, 0, chipX, chipY, chipRadius);
				chipGrad.addColorStop(0, color1);
				chipGrad.addColorStop(0.7, color2);
				chipGrad.addColorStop(1, color1);
				this.ctx.fillStyle = chipGrad;
				this.ctx.beginPath();
				this.ctx.arc(chipX, chipY, chipRadius, 0, Math.PI * 2);
				this.ctx.fill();

				const segmentCount = Math.floor(segments);
				for (let i = 0; i < segmentCount; i++) {
					const angle1 = (i / segmentCount) * Math.PI * 2;
					const angle2 = ((i + 0.5) / segmentCount) * Math.PI * 2;
					this.ctx.fillStyle = i % 2 === 0 ? '#ffffff' : color2;
					this.ctx.beginPath();
					this.ctx.moveTo(chipX, chipY);
					this.ctx.arc(chipX, chipY, chipRadius, angle1, angle2);
					this.ctx.closePath();
					this.ctx.fill();
				}

				this.ctx.fillStyle = color1;
				this.ctx.beginPath();
				this.ctx.arc(chipX, chipY, chipRadius * innerMult, 0, Math.PI * 2);
				this.ctx.fill();

				this.ctx.strokeStyle = '#ffd700';
				this.ctx.lineWidth = chipRadius * 0.07;
				this.ctx.beginPath();
				this.ctx.arc(chipX, chipY, chipRadius * goldRingMult, 0, Math.PI * 2);
				this.ctx.stroke();

				this.ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
				this.ctx.beginPath();
				this.ctx.arc(chipX, chipY, chipRadius * lensMult, 0, Math.PI * 2);
				this.ctx.fill();

				this.ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
				this.ctx.beginPath();
				this.ctx.ellipse(chipX - chipRadius * 0.2, chipY - chipRadius * 0.2, chipRadius * 0.35, chipRadius * 0.18, -0.5, 0, Math.PI * 2);
				this.ctx.fill();
			};

			drawChip(leftGlassX, glassY, glassRadius, leftColor1, leftColor2);
			drawChip(rightGlassX, glassY, glassRadius, rightColor1, rightColor2);

			this.ctx.strokeStyle = '#1a1a1a';
			this.ctx.lineWidth = radius * bridgeWidthMult;
			this.ctx.lineCap = 'round';
			this.ctx.beginPath();
			this.ctx.moveTo(leftGlassX + glassRadius * 0.65, glassY);
			this.ctx.quadraticCurveTo(cx, glassY - radius * 0.1, rightGlassX - glassRadius * 0.65, glassY);
			this.ctx.stroke();

			this.ctx.lineWidth = radius * templeWidthMult;

			// Left temple line
			this.ctx.beginPath();
			this.ctx.moveTo(leftGlassX - glassRadius * templeLeftStartX, glassY + radius * templeLeftStartY);
			this.ctx.lineTo(cx - radius * templeLeftEndX, glassY + radius * templeLeftEndY);
			this.ctx.stroke();

			// Right temple line
			this.ctx.beginPath();
			this.ctx.moveTo(rightGlassX + glassRadius * templeRightStartX, glassY + radius * templeRightStartY);
			this.ctx.lineTo(cx + radius * templeRightEndX, glassY + radius * templeRightEndY);
			this.ctx.stroke();
		}

		// ========== RENDERING ==========
		initialRender() {
			if (this.W === 0 || this.H === 0) return;
			if (this.gl) return; // the first frame of animate() is the first picture

			this.drawBackground();

			if (this.isDarkTheme && this.stars.length > 0) {
				const starAnimationEnabled = this.getSnowParamBool('starAnimationEnabled', false);
				if (starAnimationEnabled) {
					this.ctx.globalAlpha = 1.0;
					for (let i = 0; i < this.stars.length; i++) {
						this.stars[i].update();
						this.stars[i].draw(this.ctx);
					}
				} else {
					if (this.starsCanvas) {
						this.ctx.drawImage(this.starsCanvas, 0, 0);
					}
				}
			}

			for (let i = 0; i < this.snowflakes.length; i++) {
				this.snowflakes[i].draw();
			}

			this.settingsButton.draw();
		}

		animate() {
			const hasStars = this.isDarkTheme && this.stars.length > 0;
			const starAnimationEnabled = hasStars && this.getSnowParamBool('starAnimationEnabled', false);
			if (this.gl) {
				// The sky (with the stars, while they stand still) is repainted every fourth frame, which keeps the
				// hat's sparkles moving and picks up changes made in the panel, and at once after a resize or a
				// change of theme.
				// shortcut: the sparkles move at a quarter of the frame rate, paint them apart if that shows.
				// The sun or the moon is a layer of its own, over the stars and under the snow; in the opening it
				// glides in, and the stars are drawn one by one until all are out.
				const introTime = this.introTime();
				const starsAppearing = hasStars && introTime < INTRO.starsSpread + INTRO.starFade;
				const bodyTime = introTime - this.bodyStartTime();
				if (this.backgroundStale || this.frame % 4 === 0) {
					this.paintBody();
					this.drawBackground();
					if (hasStars && !starAnimationEnabled && !starsAppearing && this.starsCanvas) {
						this.ctx.drawImage(this.starsCanvas, 0, 0);
					}
					this.gl.setBackground(this.paint);
					this.backgroundStale = false;
				}
				this.frame++;
				this.gl.begin();
				if (starAnimationEnabled || starsAppearing) {
					for (let i = 0; i < this.stars.length; i++) {
						const star = this.stars[i];
						if (starAnimationEnabled) star.update();
						// Each star has its own moment to come out, and takes a little while to do it.
						star.appearAt ??= Math.random() * INTRO.starsSpread;
						this.gl.star(star, Math.min(1, Math.max(0, (introTime - star.appearAt) / INTRO.starFade)));
					}
				}
				if (bodyTime >= 0) {
					// From a whole canvas height above its place, gliding down.
					this.gl.drawBody(-this.H * (1 - glide(Math.min(1, bodyTime / INTRO.bodyDrop))));
				}
			} else {
				this.drawBackground();

				if (hasStars) {
					if (starAnimationEnabled) {
						this.ctx.globalAlpha = 1.0;
						for (let i = 0; i < this.stars.length; i++) {
							this.stars[i].update();
							this.stars[i].draw(this.ctx);
						}
					} else {
						if (this.starsCanvas) {
							this.ctx.drawImage(this.starsCanvas, 0, 0);
						}
					}
				}
			}

			this.globalWind += (this.globalWindTarget - this.globalWind) * 0.015;

			const currentBreezeSpeed = this.getBreezeSpeed();
			const currentBreezeStrength = this.getBreezeStrength();
			this.breezeAngle += currentBreezeSpeed;
			const breeze = Math.sin(this.breezeAngle) * currentBreezeStrength +
				Math.sin(this.breezeAngle * 2.3) * currentBreezeStrength * 0.3 +
				Math.sin(this.breezeAngle * 0.7) * currentBreezeStrength * 0.5;

			this.breeze = breeze; // new here: kept for what hangs in the snowfall (the disco ball's chain)
			this.maintainConstantSnowfall();

			// New here: something may hang in the middle of the snowfall (the disco ball, src/snow/DiscoBall.js): the
			// snowflakes that fall behind it are drawn first, then it, then the ones that fall in front of it.
			for (let i = 0; i < this.snowflakes.length; i++) {
				this.snowflakes[i].update(this.globalWind + breeze);
				if (!this.snowflakes[i].front) this.snowflakes[i].draw();
			}
			const middle = this.middleLayer ? this.middleLayer() : null;
			if (middle && this.gl) this.gl.drawOverlay(middle.source, middle.x, middle.y, middle.width, middle.height);
			else if (middle) this.ctx.drawImage(middle.source, middle.x, middle.y, middle.width, middle.height); // without WebGL
			for (let i = 0; i < this.snowflakes.length; i++) {
				if (this.snowflakes[i].front) this.snowflakes[i].draw();
			}

			if (this.gl) {
				this.gl.flush();
				this.drawGearGL();
			} else {
				this.settingsButton.draw();
			}

			if (!this.stopped) requestAnimationFrame(() => this.animate());
		}
	}


	const snowEngine = new SnowEngine(canvas, bottomInset);

	// The panel's controls call the engine by this name.
	window.snowEngine = snowEngine;
	window.open_parametar_dashboard = function() {
		snowEngine.open_parametar_dashboard();
	};

	return () => snowEngine.stop();
}
