/** Height-aware steel, observation decks and animated illumination for Tokyo Skytree. */
export const SKYTREE_GLSL = /* glsl */ `
uniform vec4 uSkytree; // show index, linear RGB of the monthly birthstone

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

// Convolve a soft source with the pixel footprint. Preserve its integrated
// intensity when a small lamp becomes narrower than one screen pixel.
float skyGlow(float d, float radius, float pixel) {
  float inv = inversesqrt(radius * radius + pixel * pixel / 6.0);
  return radius * inv * skySpot(d * inv);
}

// The two deck rims have roughly metre-spaced steady and chased LEDs.
// Use the measured shell circumferences to approximate the fixture counts.
// At distance, blend each pair into its average coverage.
float skyClock(float turn, float time, float dy, float pairs, float turnPixel, float heightPixel) {
  float cell = turn * pairs;
  float fw = max(turnPixel * pairs, 0.001);
  float resolved = 1.0 - smoothstep(0.24, 0.70, fw);
  float led = fract(cell + 0.5) - 0.5;
  float steady = mix(0.26, skyBand(0.5 - abs(led), 0.13, fw), resolved);
  float chase = mix(0.32, skyBand(led, 0.16, fw), resolved);
  // Sample the chase at fixed lamps up close. Its dimming tail follows
  // the moving head across the angular wrap, including on the far side.
  float d = fract(turn - resolved * led / pairs + time * 0.5 + 0.5) - 0.5;
  float head = skyGlow(d, 0.012, turnPixel);
  float tail = skyGlow(d, 0.063, turnPixel) * smoothstep(-0.012, 0.012, d);
  float core = skyGlow(dy, 0.45, heightPixel);
  float spill = skyGlow(dy, 1.95, heightPixel);
  return core * (0.13 * steady + chase * (6.2 * head + 0.92 * tail))
    + spill * (0.004 + 0.19 * skyGlow(d, 0.027, turnPixel) + 0.036 * tail);
}

/**
 * Interpret the streamed Skytree shell as three tapered legs, finer bracing,
 * the two observation decks and the segmented antenna. Local pools stay fixed
 * on the tower while the three regular exterior lighting themes change.
 */
vec3 skytreeLight(float h, vec2 axis, vec3 view, vec3 n, float time, out vec3 steelAlbedo) {
  const float TAU = 6.28318530718;
  float heightPixel = fwidth(h);
  float angle = atan(axis.y, axis.x);
  // Align the design heights with the PLATEAU shell: the flared deck
  // occupies y=351..375 and the upper ledge ends at y=464 in this tile.
  float height = h - 14.0 * smoothstep(260.0, 351.0, h)
    + 14.0 * smoothstep(464.0, 496.0, h) + 2.4 * smoothstep(496.0, 632.0, h);
  float radialFacing = abs(dot(normalize(n), vec3(cos(angle), 0.0, sin(angle))));
  float wall = 1.0 - smoothstep(0.35, 0.75, abs(n.y));

  // The three long outer legs read clearly at the wide base and draw together
  // toward the shaft. Finer diagonal members shrink with the structure.
  float legWidth = mix(0.082, 0.027, smoothstep(25.0, 465.0, height));
  float legCell = angle / TAU * 3.0;
  float mainLeg = skyLine(legCell, legWidth);
  // A rounded highlight on the three legs, averaged out at distance.
  float legSide = (fract(legCell + 0.5) - 0.5) / legWidth;
  float legLight = mix(0.49 + 0.57 * skySpot((legSide + 0.26) / 0.72), 0.82,
    smoothstep(0.45, 1.45, fwidth(legCell) / legWidth));
  // Only reset the spacing behind a deck so the uprights stay continuous.
  float braceCount = height < 350.0 ? 24.0 : 12.0;
  float angleCell = angle / TAU * braceCount;
  // Integrate a decreasing panel frequency so the bays open up gradually.
  float row = height * (0.071 - 0.000025 * height);
  float verticalBrace = skyLine(angleCell, 0.036);
  float risingBrace = skyLine(angleCell + row, 0.043);
  float fallingBrace = skyLine(angleCell - row, 0.043);
  float horizontalBrace = skyLine(row, 0.035);
  float lattice = max(verticalBrace, max(risingBrace, fallingBrace));
  lattice = max(lattice, horizontalBrace * 0.72);
  float lowerFrame = 1.0 - smoothstep(426.0, 476.0, height);
  float mast = smoothstep(460.0, 490.0, height);
  float legAndLattice = max(mainLeg * legLight, lattice * 0.68 * lowerFrame);
  float steelFace = legAndLattice * (0.28 + 0.72 * radialFacing);

  // Look through the near truss on the opaque mesh. In horizontal section
  // the viewing ray cuts a chord through the shaft. Its closest approach
  // determines whether we see the illuminated core or the far-side braces.
  float invHorizontal = inversesqrt(max(dot(view.xz, view.xz), 0.01));
  vec2 towardEye = view.xz * invHorizontal;
  float depth = max(dot(axis, towardEye), 0.0);
  float side = dot(axis, vec2(-towardEye.y, towardEye.x));
  const float coreRadius = 4.0;
  float halfChord = sqrt(max(0.0, coreRadius * coreRadius - side * side));
  float slope = view.y * invHorizontal;
  float coreH = h - max(0.0, depth - halfChord) * slope;
  float corePixel = max(0.25, fwidth(side));
  float coreMask = skyBand(side, coreRadius, corePixel) * smoothstep(8.0, 28.0, coreH)
    * (1.0 - smoothstep(334.0, 351.0, coreH));
  vec2 back = axis - 2.0 * depth * towardEye;
  float backCell = atan(back.y, back.x) * 24.0 / TAU;
  float backH = h - 2.0 * depth * slope;
  float backRow = backH * (0.071 - 0.000025 * backH);
  float rear = max(skyLine(backCell + backRow, 0.034), skyLine(backCell - backRow, 0.034));
  float gap = (1.0 - max(mainLeg, lattice)) * wall * smoothstep(1.0, 6.0, depth)
    * smoothstep(18.0, 42.0, h) * (1.0 - smoothstep(341.0, 351.0, h));
  float farSteel = rear * gap * (1.0 - coreMask) * smoothstep(0.0, 25.0, backH);
  float coreLight = gap * coreMask * (0.38 + 0.62 * halfChord / coreRadius);

  // Dim the cavities but leave the internal supports visible in daylight.
  float innerShade = 1.0 - radialFacing;
  vec3 shadowSteel = vec3(0.29, 0.34, 0.41);
  vec3 litSteel = vec3(0.55, 0.60, 0.67);
  steelAlbedo = mix(shadowSteel, litSteel, steelFace);
  steelAlbedo *= 1.0 - 0.28 * innerShade;
  steelAlbedo *= 1.0 - 0.77 * gap + 0.45 * farSteel + 0.52 * coreLight;

  // Three window ribbons sit between the projecting ledges of the flared
  // deck. The bottom ribbon is shorter where the cone meets the shaft.
  float lowerDeck = smoothstep(336.8, 337.4, height)
    * (1.0 - smoothstep(350.5, 353.0, height));
  float lowerTop = skySpot((height - 350.0) / 0.78);
  float lowerHorizontal = smoothstep(0.55, 0.86, abs(n.y));
  float lowerGrid = angle / TAU * 72.0;
  float level = (height - 337.5) / 5.0;
  float mullions = skyLine(lowerGrid, 0.415);
  float glazing = skyLine(level, 0.32) * smoothstep(337.4, 338.1, height)
    * (1.0 - smoothstep(349.2, 349.7, height));
  float lowerGlass = mullions * glazing * wall;
  // Recess the light behind the mullions. Its apparent alignment slides
  // past the fixed frames on an oblique approach.
  float lateral = dot(towardEye, vec2(-sin(angle), cos(angle)));
  float inset = skyLine(lowerGrid - 0.37 * lateral, 0.32);
  float ceiling = skyLine(level - 0.235 - 0.10 * clamp(slope, -1.0, 1.0), 0.055);
  float interior = lowerGlass * inset * ceiling;
  float lowerRoom = mix(0.22, 0.88,
    hash21(vec2(floor(lowerGrid + 0.5), floor(level + 0.5) + 71.0)));
  lowerRoom = mix(lowerRoom, 0.48, smoothstep(0.42, 1.1, max(fwidth(lowerGrid), fwidth(level))));

  // The Tembo Galleria's spiral rises around the mast between 445 and 450 m.
  // Its glazing follows that rise around the circumference. The service pier at
  // the wrap seam is kept solid so the height change has somewhere to end.
  float turn = fract(angle / TAU);
  float radius = length(axis);
  float galleryFloor = 459.0 + 4.8 * turn;
  float upperGallery = smoothstep(442.2, 444.4, height)
    * (1.0 - smoothstep(450.4, 452.7, height));
  float upperGrid = angle / TAU * 96.0;
  // Follow the same survey elevations as the helical mesh, including the
  // final section above the step in the original PLATEAU roof.
  float rise = h - galleryFloor;
  float pixel = max(fwidth(rise), 0.001);
  float pier = 1.0 - smoothstep(0.093, 0.115, abs(angle));
  float outerGallery = smoothstep(18.6, 19.3, radius) * smoothstep(458.4, 458.8, h)
    * (1.0 - smoothstep(466.2, 466.6, h));
  float wrap = outerGallery * wall * radialFacing * (1.0 - pier);
  float upperGlass = skyLine(upperGrid, 0.39) * skyBand(rise - 1.1, 0.88, pixel) * wrap;
  float galleryRoom = mix(0.16, 0.74, hash11(floor(upperGrid + 0.5) + 319.0));
  galleryRoom = mix(galleryRoom, 0.45, smoothstep(0.42, 1.1, fwidth(upperGrid)));
  float rampLine = skyBand(rise, 0.21, pixel) * wrap;
  // The recessed ceiling and handrail follow the incline behind the glass.
  float innerRise = rise - 0.86 * slope;
  float handrail = skyGlow(innerRise - 0.85, 0.10, pixel);
  float ceilingLine = skyGlow(innerRise - 1.84, 0.24, pixel);
  float galleryInset = skyLine(upperGrid - 0.72 * lateral, 0.40);
  float galleryInterior = (0.16 * handrail + 0.40 * ceilingLine) * galleryInset * upperGlass;

  float upperMass = max(outerGallery, max(upperGallery * wall,
    smoothstep(459.5, 461.0, h) * (1.0 - smoothstep(465.9, 466.4, h))));
  // The overhanging equipment floor and its roof separate the glazing
  // from the clock. Avoid drawing bright diagonal steel across this fascia.
  float fascia = smoothstep(350.0, 352.0, height) * (1.0 - smoothstep(375.1, 375.6, h));
  float deckMass = max(max(lowerDeck, upperMass), fascia);
  float louvres = skyLine(h * 1.4, 0.18) * wall * fascia;
  steelAlbedo = mix(steelAlbedo, vec3(0.10, 0.13, 0.17) * (0.7 + louvres), fascia);
  float lowerRim = max(
    skyGlow(height - 340.0, 0.66, heightPixel),
    skyGlow(height - 345.0, 0.54, heightPixel) * 0.78
  );
  lowerRim = max(lowerRim, skyGlow(height - 350.0, 0.62, heightPixel));
  float upperRim = skyGlow(height - 443.1, 0.72, heightPixel)
    + skyGlow(rise - 2.1, 0.15, pixel) * wrap;
  float deckRim = max(lowerRim, upperRim) * wall;
  // The aluminium edges stand out against the shaded undersides. On top,
  // radial seams and an inset drainage channel break up the annular roof.
  float roof = smoothstep(374.8, 375.0, h) * (1.0 - smoothstep(375.25, 375.5, h))
    * max(n.y, 0.0);
  roof = max(roof, smoothstep(458.6, 459.0, h) * (1.0 - smoothstep(466.1, 466.45, h))
    * max(n.y, 0.0));
  float channel = skyGlow(radius - (h < 410.0 ? 27.9 : 18.9), 0.24, fwidth(radius));
  float roofJoint = skyLine(h < 410.0 ? lowerGrid : upperGrid, 0.023);
  vec3 cladding = vec3(0.26, 0.31, 0.37);
  steelAlbedo = mix(steelAlbedo, cladding * (0.42 + 0.58 * lowerHorizontal), lowerDeck);
  steelAlbedo = mix(steelAlbedo, cladding * (0.45 + 0.55 * abs(n.y)), upperMass);
  steelAlbedo = mix(steelAlbedo, cladding * (1.0 - 0.68 * channel - 0.28 * roofJoint), roof);
  float edgeFacing = max(0.0, 1.0 - abs(dot(n, view)));
  vec3 glassTint = mix(vec3(0.035, 0.078, 0.125), vec3(0.24, 0.39, 0.53), edgeFacing * edgeFacing);
  steelAlbedo = mix(steelAlbedo, glassTint, max(lowerGlass, upperGlass));
  steelAlbedo = mix(steelAlbedo, vec3(0.075, 0.087, 0.098), pier * upperMass * 0.9);

  // Four banks of four tiers, with 40 panel faces around the antenna.
  // Their mounting heights are approximate. Filter the fine seams at distance.
  float bank = smoothstep(549.5, 550.5, h) * (1.0 - smoothstep(589.5, 590.5, h));
  float joint = skyLine((h - 550.0) / 10.0, 0.051);
  float tier = skyLine((h - 550.0) / 2.5, 0.041);
  float panel = skyLine(angle / TAU * 40.0, 0.055);
  float arrayLight = (1.0 - 0.68 * joint) * (1.0 - 0.41 * tier) * (1.0 - 0.37 * panel);
  float cornerPost = skyLine(angle / TAU * 6.0, 0.067);
  float strut = max(skyLine(angle / TAU * 6.0 + h / 7.2, 0.049),
                    skyLine(angle / TAU * 6.0 - h / 7.2, 0.049));
  float support = 0.30 + 0.62 * max(cornerPost, strut);
  float housing = smoothstep(612.0, 616.0, h);
  float antennaDetail = mix(mix(support, arrayLight, bank), 0.82 - 0.12 * panel, housing);
  // Keep horizontal access platforms in shade below the floodlit panels.
  float relief = (0.23 + 0.77 * wall) * antennaDetail;
  steelAlbedo = mix(steelAlbedo, vec3(0.46, 0.50, 0.56) * (0.37 + 0.63 * relief), mast);

  // 2020 renewal storyboard: two quiet 30 s phrases, then two 60 s shows.
  // Envelopes within each phrase are artistic estimates, in seconds.
  bool show = time >= 60.0;
  float t = mod(time, show ? 60.0 : 30.0);
  float action = smoothstep(0.0, 4.0, t)
    * (1.0 - (show ? smoothstep(54.0, 60.0, t) : smoothstep(26.0, 30.0, t)));
  float lane = angle * 3.0;
  float corner = skySpot(sin(lane * 0.5) / 0.42);
  // Indirect wash from the floodlights softens the hard steel silhouettes.
  float bounce = skyLine(angleCell + row, 0.14)
    + skyLine(angleCell - row, 0.14);
  float cavity = 1.0 - 0.83 * gap;
  float flood = ((0.032 + 0.08 * corner + 0.031 * bounce * lowerFrame) * cavity
    + 0.42 * steelFace + 0.095 * farSteel)
    * (1.0 - mast) * (0.65 + 0.35 * wall);
  // A compact emitter and the softer pool it casts onto the nearby truss.
  // Differentiate the unwrapped grid to avoid a bright seam at +/- pi.
  vec2 turnStep = vec2(dFdx(angle), dFdy(angle)) / TAU;
  float turnPixel = dot(abs(fract(turnStep + 0.5) - 0.5), vec2(1.0));
  float rowPixel = fwidth(row);
  float cellPixel = turnPixel * braceCount;
  vec2 offset = fract(vec2(angleCell, row) + 0.5) - 0.5;
  float blurX = smoothstep(0.55, 1.2, cellPixel);
  float blurY = smoothstep(0.55, 1.2, rowPixel);
  float pinX = mix(skyGlow(offset.x, 0.079, cellPixel), 1.772454 * 0.079, blurX);
  float pinY = mix(skyGlow(offset.y, 0.027, rowPixel), 1.772454 * 0.027, blurY);
  float poolX = mix(skyGlow(offset.x, 0.27, cellPixel), 1.772454 * 0.27, blurX);
  float poolY = mix(skyGlow(offset.y, 0.092, rowPixel), 1.772454 * 0.092, blurY);
  float pin = pinX * pinY;
  float pool = poolX * poolY;
  float node = (3.35 * pin + 0.115 * pool) * wall * lowerFrame;
  float id = hash21(vec2(mod(floor(angleCell + 0.5), braceCount), floor(row + 0.5)));
  float glint = smoothstep(0.78, 1.0, cos(TAU * (id + time * floor(22.0 + 27.0 * id) / 180.0)));
  glint = mix(glint, 0.12, max(blurX, blurY));
  float tip = smoothstep(597.0, 631.0, height);
  // Narrow beams overlap near the crown, leaving soft scallops below it.
  float crown = skyGlow(h - 630.6, 1.65, heightPixel);
  float crownSpill = skyGlow(h - 631.5, 5.4, heightPixel);
  float scallop = 0.5 + 0.5 * cos(angle * 12.0);
  float uplight = mix(0.58 + 0.42 * scallop, 1.0, tip);
  // Keep a continuous luminous spine when the support is only a pixel wide.
  float farMast = smoothstep(0.8, 3.8, heightPixel);
  float beam = mix(relief, 0.62 + 0.16 * bank, 0.65 * farMast);
  float beacon = mast * (0.035 + 0.53 * beam + 0.47 * tip)
    * uplight + (1.65 + farMast) * crown + 0.58 * crownSpill;
  vec3 silver = vec3(0.75, 0.86, 1.0);
  vec3 gold = vec3(1.0, 0.58, 0.19);
  vec3 theme;
  float mode = uSkytree.x;
  // The white-gold floodlights sit under the two galleries. Their beams
  // catch the outer steel before falling off into the coloured shaft.
  float belowLowerDeck = skySpot((height - 338.0) / 44.0);
  float belowUpperDeck = skySpot((height - 444.0) / 29.0);
  float underDeckSpill = (belowLowerDeck + belowUpperDeck)
    * wall * (1.26 * steelFace + 0.32 * farSteel + 0.10 * cavity);
  if (mode == 4.0) {
    // After midnight the crown and the moving intersections stay brightest.
    // A quiet birthstone reflection carries into the upper gain tower.
    float wave = 0.5 + 0.5 * sin(height * 0.046 - time * TAU * 25.0 / 180.0 + lane);
    float lowerTruss = smoothstep(20.0, 42.0, height) * (1.0 - smoothstep(320.0, 338.0, height));
    float upperGain = mast * (1.0 - smoothstep(604.0, 625.0, height));
    float quietSteel = lowerTruss * wall * (0.035 * steelFace + 0.07 * farSteel + 0.026 * bounce);
    theme = uSkytree.yzw
        * (0.72 * tip * tip * uplight + 2.6 * crown + 1.55 * crownSpill
          + upperGain * beam * (0.10 + 0.13 * antennaDetail))
      + silver * (quietSteel * (0.72 + 0.28 * wave)
        + node * (0.18 + glint * (0.72 + wave)) * lowerTruss);
  } else if (mode == 3.0) {
    // White floods, with prismatic light confined to the two reinforced
    // sections and the gain tower. The deck accents stay crimson.
    float zone = max(mast, max(skySpot((height - 150.0) / 18.0), skySpot((height - 250.0) / 18.0)));
    vec3 spectrum = 0.52 + 0.48 * cos(height * 0.046 - time * TAU * 11.0 / 180.0 + vec3(0.0, -2.094, 2.094));
    theme = mix(silver, spectrum * spectrum, zone) * (1.45 * flood + beacon)
      + silver * node * (0.2 + glint);
  } else if (mode == 0.0) {
    // Iki: cool light behind the steel. Two groups of bubbles drift upward
    // from the 150 and 250 m luminaires before the larger rings emerge.
    vec3 blue = vec3(0.16, 0.54, 1.0);
    float core = (1.0 - mast) * (0.025 + 0.050 * (1.0 - corner)) * cavity
      + 0.32 * coreLight * (0.86 + 0.14 * cos(coreH * 0.036 - time * TAU * 15.0 / 180.0));
    // Faint scattered light around the cylinder stays behind the front legs.
    core += 0.055 * gap * skySpot(side / 9.0) * (1.0 - coreMask);
    vec3 beaconColor = mix(blue, silver, smoothstep(596.0, 620.0, height));
    float bubbles = skySpot((height - 150.0 - 1.7 * t) / 33.0)
      + skySpot((height - 250.0 - 2.0 * t) / 37.0);
    float foam = smoothstep(0.34, 1.0, cos(height * 0.15 - t * 1.55 + 5.0 * id));
    theme = blue * (0.8 * core + 0.34 * flood) + beaconColor * beacon
      + silver * (0.21 * flood + 0.25 * tip + 0.15 * node)
      + vec3(1.0, 0.82, 0.60) * underDeckSpill * 0.42;
    if (!show) {
      theme += silver * node * bubbles * foam * action * 1.9;
    } else {
      float rings = skySpot((height - 36.0 * (t - 3.0)) / 16.0)
        + skySpot((height - 39.0 * (t - 8.0)) / 23.0);
      // Emerald light pours from the crown, rebounds, then collects
      // halfway down the shaft before bursting into pastel droplets.
      float water = 634.0 - 600.0 * smoothstep(14.0, 23.0, t)
        + 600.0 * smoothstep(23.0, 32.0, t) - 399.0 * smoothstep(32.0, 40.0, t);
      float surge = smoothstep(12.0, 15.0, t) * (1.0 - smoothstep(38.0, 44.0, t));
      float front = skySpot((height - water) / 55.0);
      vec3 emerald = vec3(0.055, 0.96, 0.66);
      theme = mix(theme, emerald * (core + flood + beacon), surge * smoothstep(water - 35.0, water + 35.0, height));
      float burst = skySpot((abs(height - 235.0) - 36.0 * max(t - 45.0, 0.0)) / 64.0);
      vec3 pastel = 0.62 + 0.36 * cos(vec3(0.0, 2.09, 4.19) + lane + height * 0.022 - t * 0.49);
      theme += silver * (rings + surge * front) * (flood + 0.35 * beacon + node) * action
        + pastel * burst * smoothstep(36.0, 44.0, t) * (flood + 1.8 * node * foam) * action;
    }
  } else if (mode == 1.0) {
    // Miyabi: Edo purple on the three corners. A silver ribbon winds up
    // from each foot; a pair of counter-rotating fans opens in the show.
    vec3 purple = vec3(0.47, 0.12, 0.92);
    theme = purple * (flood * (0.47 + 1.28 * corner) + beacon + 0.06 * coreLight)
      + gold * (node * (0.18 + glint) + 0.16 * flood * (1.0 - corner));
    float goldLeg = skySpot((legCell + 1.0) / 0.19) * (1.0 - smoothstep(35.0, 160.0, height));
    theme = mix(theme, gold * (1.8 * flood + 0.22 * node), goldLeg);
    float lift = height - t * (show ? 10.0 : 18.0);
    float ribbon = skySpot(sin(0.5 * (lane - 0.025 * lift)) / 0.42) * skySpot(lift / 157.0);
    if (show) {
      float spread = 0.14 + 0.65 * (0.5 - 0.5 * cos(t * 0.32));
      float spin = t * 0.22 + height * 0.004;
      float fans = max(skySpot(sin(angle - spin) / spread), skySpot(cos(angle + spin) / spread));
      float folds = 0.5 + 0.5 * cos(20.0 * (angle - spin));
      theme += mix(gold, silver, folds) * fans * skySpot(lift / 190.0) * action
        * (flood + 0.55 * node + 0.35 * beacon);
    } else {
      theme += silver * ribbon * action * (flood + 0.68 * node);
    }
  } else {
    // Nobori: the three vertical orange flags sway about fixed poles.
    float sway = 0.40 * sin(height * 0.018 - t * 0.51) + 0.16 * sin(height * 0.043 - t * 0.74);
    float flag = smoothstep(-0.55, 0.8, cos(lane + action * sway));
    vec3 orange = vec3(1.0, 0.245, 0.038);
    theme = mix(orange, gold, 0.32 * flag) * (flood * (0.31 + flag) + beacon + 0.048 * coreLight);
    theme *= 0.10 + 0.90 * smoothstep(20.0, 230.0, height);
    if (show) {
      float hoist = mod(t, 20.0) * 51.0 - 190.0;
      float crest = skySpot((height - hoist - 39.0 * cos(lane + t * 0.55)) / 66.0);
      vec3 silk = mix(vec3(1.0, 0.056, 0.01), vec3(1.0, 0.88, 0.51), flag);
      theme += silk * action * crest * (1.6 * flood + node + 0.68 * beacon);
    }
  }
  if (mode == 1.0 || mode == 2.0) {
    vec3 ivory = vec3(1.0, 0.74, 0.42);
    // Warm lattice above the gallery, followed by separate colour banks
    // and a white terminal section. Leave the collars between banks dark.
    float collar = smoothstep(502.0, 512.0, h) * (1.0 - smoothstep(595.0, 605.0, h));
    vec3 dye = mode == 1.0 ? vec3(0.58, 0.07, 1.0) : vec3(1.0, 0.24, 0.018);
    theme = mix(theme, dye * beacon * (0.35 + 1.60 * arrayLight), collar);
    theme += ivory * (underDeckSpill + mast * (1.0 - smoothstep(495.0, 505.0, h))
      * (0.13 + 1.20 * strut + 0.62 * cornerPost));
    theme = mix(theme, silver * (1.2 + 0.85 * beacon), smoothstep(603.0, 622.0, h));
  }
  // Reflected amber downlight weakens away from the lower deck.
  float downlight = skySpot((h - 348.0) / 52.0) * wall * (0.08 + steelFace);
  if (mode < 3.0) theme += gold * downlight * (mode == 1.0 ? 0.39 : 0.16);
  theme *= (1.0 - 0.96 * deckMass) * (1.0 - 0.85 * fascia);
  float interiorGain = mode == 4.0 ? 0.15 : 1.0;
  theme += silver * roof * (0.011 + 0.014 * roofJoint) * (1.0 - 0.75 * channel) * interiorGain;
  theme += silver * outerGallery * pier * wall * (0.016 * interiorGain);
  theme += silver * louvres * (0.012 * interiorGain);
  theme += vec3(1.0, 0.83, 0.63) * interior * (0.08 + 0.24 * lowerRoom) * interiorGain;

  // Physical y coordinates on the Sumida mesh, below each lip so that
  // the horizontal roof does not light up as a solid disc.
  float rimY = h < 412.0 ? 374.25 : 462.55;
  if (abs(h - rimY) < 8.0 + heightPixel) {
    float pairs = h < 412.0 ? 91.0 : 49.0;
    float rim = 1.0 - smoothstep(1.4, 3.6, abs(h - rimY) - 0.5 * heightPixel);
    theme += silver * wall * (1.0 - outerGallery) * rim * skyClock(turn, time, h - rimY, pairs, turnPixel, heightPixel);
  }
  float lowerWindowLight = lowerGlass * lowerRoom * 0.44;
  float galleryWindowLight = upperGlass * galleryRoom * 0.42;
  float edge = deckRim * (0.11 + 0.15 * lowerTop + 0.12 * upperGallery);
  vec3 galleriaGlow = vec3(0.38, 0.46, 0.55) * rampLine * 0.19
    + vec3(0.96, 0.85, 0.69) * galleryInterior;
  return theme + interiorGain * (vec3(0.36, 0.43, 0.51) * lowerWindowLight
    + vec3(0.42, 0.51, 0.61) * galleryWindowLight + galleriaGlow
    + (mode == 3.0 ? vec3(1.0, 0.019, 0.034) * 3.0 : silver) * edge);
}
`;
