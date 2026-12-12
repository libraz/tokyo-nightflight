/** Height-aware steel, observation decks and animated illumination for Tokyo Skytree. */
export const SKYTREE_GLSL = /* glsl */ `
// Average the covered interval across a pixel, including at grazing angles.
float skyBand(float d, float width, float pixel) {
  float overlap = min(d + 0.5 * pixel, width) - max(d - 0.5 * pixel, -width);
  return clamp(overlap / pixel, 0.0, 1.0);
}

float skyLine(float x, float width) {
  float d = abs(fract(x + 0.5) - 0.5);
  float pixel = max(fwidth(x), 0.001);
  return mix(skyBand(d, width, pixel), 2.0 * width, smoothstep(0.35, 0.85, pixel));
}

float skySpot(float x) {
  return exp(-x * x);
}

/**
 * Interpret the streamed Skytree shell as three tapered legs, finer bracing,
 * the two observation decks and the segmented antenna. Local pools stay fixed
 * on the tower while the three regular exterior lighting themes change.
 */
vec3 skytreeLight(float h, float angle, vec3 n, float time, out vec3 steelAlbedo) {
  const float TAU = 6.28318530718;
  float height = clamp(h, 0.0, 634.0);
  float radialFacing = abs(dot(normalize(n), vec3(cos(angle), 0.0, sin(angle))));
  float wall = 1.0 - smoothstep(0.35, 0.75, abs(n.y));

  // The three long outer legs read clearly at the wide base and draw together
  // toward the shaft. Finer diagonal members shrink with the structure.
  float legWidth = mix(0.082, 0.027, smoothstep(25.0, 465.0, height));
  float mainLeg = skyLine(angle / TAU * 3.0, legWidth);
  // Only reset the spacing behind a deck so the uprights stay continuous.
  float braceCount = height < 350.0 ? 24.0 : 12.0;
  float angleCell = angle / TAU * braceCount;
  float panelHeight = mix(13.5, 20.0, smoothstep(0.0, 430.0, height));
  float verticalBrace = skyLine(angleCell, 0.036);
  float risingBrace = skyLine(angleCell + height / panelHeight, 0.043);
  float fallingBrace = skyLine(angleCell - height / panelHeight, 0.043);
  float horizontalBrace = skyLine(height / panelHeight, 0.035);
  float lattice = max(verticalBrace, max(risingBrace, fallingBrace));
  lattice = max(lattice, horizontalBrace * 0.72);
  float lowerFrame = 1.0 - smoothstep(426.0, 476.0, height);
  float mast = smoothstep(460.0, 490.0, height);
  float legAndLattice = max(mainLeg * 0.94, lattice * 0.68 * lowerFrame);
  float steelFace = legAndLattice * (0.28 + 0.72 * radialFacing);

  // The center of the tower stays in shadow so the outer lattice has depth.
  float innerShade = 1.0 - radialFacing;
  vec3 shadowSteel = vec3(0.29, 0.34, 0.41);
  vec3 litSteel = vec3(0.55, 0.60, 0.67);
  steelAlbedo = mix(shadowSteel, litSteel, steelFace);
  steelAlbedo *= 1.0 - 0.28 * innerShade;

  // The lower Tembo Deck reads as several stacked slabs. Keep the soffits
  // dark and use narrow, sparse windows through the occupied middle level.
  float lowerDeck = smoothstep(337.0, 340.0, height)
    * (1.0 - smoothstep(350.5, 353.0, height));
  float lowerSoffit = max(
    skySpot((height - 340.1) / 0.72),
    skySpot((height - 345.0) / 0.58) * 0.72
  );
  float lowerTop = skySpot((height - 350.0) / 0.78);
  float lowerHorizontal = smoothstep(0.38, 0.86, abs(n.y));
  float lowerUnderside = lowerSoffit * smoothstep(0.0, 0.65, -n.y);
  float lowerGrid = angle / TAU * 72.0;
  vec2 lowerCells = vec2(lowerGrid, (height - 345.0) / 1.55);
  float lowerGlass = skyLine(lowerCells.x, 0.36) * skyLine(lowerCells.y, 0.30)
    * wall * skySpot((height - 345.2) / 2.4);
  float lowerRoom = mix(0.22, 0.88,
    hash21(vec2(floor(lowerCells.x + 0.5), floor(lowerCells.y + 0.5) + 71.0)));
  lowerRoom = mix(lowerRoom, 0.48, smoothstep(0.42, 1.1, max(fwidth(lowerCells.x), fwidth(lowerCells.y))));

  // The Tembo Galleria's spiral rises around the mast between 445 and 450 m.
  // Its glazing follows that rise around the circumference. The service pier at
  // the wrap seam is kept solid so the height change has somewhere to end.
  float turn = fract(angle / TAU);
  float galleryFloor = 445.0 + 4.8 * turn;
  float upperGallery = smoothstep(442.2, 444.4, height)
    * (1.0 - smoothstep(450.4, 452.7, height));
  float upperGrid = angle / TAU * 96.0;
  float rise = height - galleryFloor;
  float pixel = max(fwidth(rise), 0.001);
  float pier = 1.0 - smoothstep(0.075, 0.12, abs(angle));
  float wrap = upperGallery * wall * (1.0 - pier);
  float upperGlass = skyLine(upperGrid, 0.39) * skyBand(rise - 1.1, 0.88, pixel) * wrap;
  float galleryRoom = mix(0.16, 0.74, hash11(floor(upperGrid + 0.5) + 319.0));
  galleryRoom = mix(galleryRoom, 0.45, smoothstep(0.42, 1.1, fwidth(upperGrid)));
  float rampLine = skyBand(rise, 0.29, pixel) * wrap;

  float lowerBands = max(lowerDeck, lowerHorizontal * max(lowerSoffit, lowerTop));
  float upperMass = upperGallery * wall;
  float deckMass = max(lowerBands, upperMass);
  float lowerRim = max(
    skySpot((height - 340.0) / 0.66),
    skySpot((height - 345.0) / 0.54) * 0.78
  );
  lowerRim = max(lowerRim, skySpot((height - 350.0) / 0.62));
  float upperRim = max(
    skySpot((height - 443.1) / 0.72),
    skySpot((height - 451.0) / 0.68)
  );
  float deckRim = max(lowerRim, upperRim) * wall;
  steelAlbedo = mix(steelAlbedo, vec3(0.012, 0.020, 0.030),
    lowerBands * (0.74 + 0.24 * lowerUnderside));
  steelAlbedo = mix(steelAlbedo, vec3(0.010, 0.019, 0.032), upperMass * 0.88);
  steelAlbedo = mix(steelAlbedo, vec3(0.12, 0.16, 0.20), lowerGlass * 0.52);
  steelAlbedo = mix(steelAlbedo, vec3(0.018, 0.030, 0.044), upperGlass * 0.88);
  steelAlbedo = mix(steelAlbedo, vec3(0.075, 0.087, 0.098), pier * upperMass * 0.9);

  // The mast is assembled from narrow sections with recessed maintenance rings.
  float mastSection = skyLine(height / 12.0, 0.10) * mast;
  float mastRibs = 0.5 + 0.5 * cos(angle * 10.0);
  float antennaDetail = max(mastSection * 0.52, mastRibs * 0.20 * mast) * radialFacing;
  steelAlbedo = mix(steelAlbedo, vec3(0.42, 0.48, 0.57), mast);
  steelAlbedo = mix(steelAlbedo, vec3(0.25, 0.31, 0.37), antennaDetail * 0.48);

  // Three fixed families of uplights create gentle pools on the steel.
  // The lit areas stay tied to fixtures around the base, without camera-facing
  // bands or an artificial pulse running over the whole shaft.
  float fixture = skySpot(sin(angle * 1.5) / 0.32);
  float pool = fixture * exp(-height / 255.0) * lowerFrame;
  float structure = max(steelFace * lowerFrame, antennaDetail * 0.28);
  float lightLevel = structure * (0.48 + 0.34 * pool);

  vec3 iki = vec3(0.040, 0.235, 0.49) * lightLevel;
  float fan = 0.5 + 0.5 * cos(angle * 4.0 - time * 0.62 + sin(height * 0.018));
  float gold = smoothstep(0.90, 0.99, fan) * steelFace * lowerFrame;
  vec3 miyabi = vec3(0.245, 0.083, 0.42) * lightLevel
    + vec3(0.20, 0.12, 0.042) * gold * 0.46;
  float banner = 0.5 + 0.5 * cos(angle * 3.0 - height * 0.035 + time * 0.52);
  vec3 nobori = mix(vec3(0.32, 0.085, 0.014), vec3(0.52, 0.22, 0.036), banner)
    * lightLevel;
  float cycle = mod(time, 60.0);

  // Iki's white bubbles rise through the two brightest portions of the shaft.
  float bubbleAngleA = fract(angle / TAU + time * 0.019);
  float bubbleAngleB = fract(angle / TAU - time * 0.015 + 0.37);
  float riseA = fract(time * 8.0 / 74.0);
  float riseB = fract(time * 6.56 / 66.0);
  float bubble1 = skySpot((height - (150.0 + riseA * 74.0)) / 3.0)
    * skySpot(min(bubbleAngleA, 1.0 - bubbleAngleA) / 0.014)
    * smoothstep(0.0, 0.10, min(riseA, 1.0 - riseA));
  float bubble2 = skySpot((height - (250.0 + riseB * 66.0)) / 3.6)
    * skySpot(min(bubbleAngleB, 1.0 - bubbleAngleB) / 0.018)
    * smoothstep(0.0, 0.10, min(riseB, 1.0 - riseB));
  iki += vec3(0.50, 0.70, 0.88) * (bubble1 + bubble2) * (0.28 + 0.48 * steelFace);

  // Keep the broadcast mast legible in every theme, with the theme's own hue.
  float tip = smoothstep(585.0, 635.0, height);
  float collar = smoothstep(0.31, 0.49, abs(fract(height / 14.0) - 0.5));
  float ribs = 0.75 + 0.25 * cos(12.0 * angle);
  float beacon = mast * (0.14 + 0.37 * antennaDetail + 0.74 * tip)
    * ribs * (1.0 - 0.65 * collar);
  beacon += 1.6 * smoothstep(626.0, 634.0, height);
  iki += vec3(0.27, 0.56, 1.0) * beacon;
  miyabi += vec3(0.58, 0.26, 0.95) * beacon;
  nobori += vec3(1.0, 0.45, 0.12) * beacon;

  vec3 theme = mix(iki, miyabi, smoothstep(18.0, 20.0, cycle));
  theme = mix(theme, nobori, smoothstep(38.0, 40.0, cycle));
  theme = mix(theme, iki, smoothstep(58.0, 60.0, cycle));
  theme *= 1.0 - 0.96 * deckMass;

  // Panasonic's clock lights travel around both observation decks in about
  // two seconds. A fine white edge and individual glazing slits define the rings.
  float clockAngle = abs(fract(angle / TAU + time * 0.5 + 0.5) - 0.5);
  float clock350 = skySpot((height - 359.0) / 1.5);
  float clock450 = skySpot((height - 455.0) / 1.5);
  float clock = (clock350 + clock450) * skySpot(clockAngle / 0.014);
  float halo = (clock350 + clock450) * skySpot(clockAngle / 0.036);
  float lowerWindowLight = lowerGlass * lowerRoom * 0.16;
  float galleryWindowLight = upperGlass * galleryRoom * 0.18;
  float edge = deckRim * (0.055 + 0.09 * lowerTop + 0.07 * upperGallery);
  vec3 galleriaGlow = vec3(0.38, 0.46, 0.55) * rampLine * 0.10;
  return theme + vec3(0.36, 0.43, 0.51) * lowerWindowLight
    + vec3(0.42, 0.51, 0.61) * galleryWindowLight + galleriaGlow
    + vec3(0.58, 0.72, 0.88) * (edge + 0.96 * clock + 0.12 * halo);
}
`;
