/** Shinjuku's Sumitomo tower and the sloping atrium roof on its north side.
 * Coordinates are metres on the Shinjuku shell, after the base height adjustment. */
export const SUMITOMO_FACADE = /* glsl */ `
  // Match the storey and bay spacing used by the night-time office lights.
  float along = dot(vPos.xz, tangent);
  float floorY = (h - 199.4) / 3.78;
  float band = skyLine(floorY, 0.19);
  float mullion = skyLine(along / 1.68, 0.05);
  float equipment = smoothstep(199.1, 199.5, h);
  vec3 windows = mix(vec3(0.055, 0.113, 0.17), vec3(0.29, 0.34, 0.39), mullion);
  vec3 finish = mix(windows, vec3(0.49, 0.51, 0.52), band);
  float vent = skyLine(h / 0.61, 0.17);
  finish = mix(finish, vec3(0.17, 0.20, 0.23) * (0.62 + 0.70 * vent), equipment);
  float shaft = wall * smoothstep(24.0, 27.0, h);
  albedo = mix(albedo, finish, shaft);
  reflection *= 1.0 - shaft * max(equipment, max(mullion, band));
  emissive *= 1.0 - shaft * max(equipment, 0.88 * band);

  if (h < 29.0) {
    // Align the glazing with the street edges. Carry the grid over the hip
    // joints, keeping the exposed metal apron around the skylight.
    vec2 q = vPos.xz - vec2(-5370.0, -2150.0);
    vec2 site = vec2(dot(q, vec2(0.981, -0.196)), dot(q, vec2(0.196, 0.981)));
    float roof = smoothstep(0.53, 0.80, n.y) * smoothstep(15.4, 16.0, h);
    // The street frontage under the eaves has taller entrance glass.
    float lobby = wall * (1.0 - smoothstep(15.4, 16.1, h));
    float post = skyLine(along / 3.0, 0.044);
    float transom = skyLine((h - 0.5) / 5.0, 0.052);
    float trim = max(post, transom);
    float doors = skyLine(along / 15.0, 0.23) * (1.0 - smoothstep(4.6, 5.1, h));
    vec3 foyer = mix(vec3(0.052, 0.114, 0.157), vec3(0.35, 0.40, 0.46), trim);
    albedo = mix(albedo, foyer, lobby);
    vec3 inside = vec3(0.045, 0.053, 0.064) + doors * vec3(0.22, 0.12, 0.046);
    emissive = mix(emissive, inside * (1.0 - 0.94 * trim) * uLights, lobby);
    reflection *= 1.0 - lobby * (0.40 + 0.60 * trim);

    float north = -site.y;
    float halfWidth = 23.0 + clamp((north - 20.0) / 54.0, 0.0, 1.0) * 15.0;
    float border = min(halfWidth - abs(site.x + 6.0), min(north - 20.5, 75.6 - north));
    float footprint = max(0.03, fwidth(border));
    float canopy = smoothstep(-footprint, footprint, border);
    float curb = skyBand(border, 0.44, footprint);
    vec2 grid = vec2(site.x + 6.0, north - 20.5);
    // A second grid lies below the panes. Shift it with the line of sight
    // so the diagonal webs slide behind the fixed outer mullions.
    vec2 eye = vec2(dot(view.xz, vec2(0.981, -0.196)), dot(view.xz, vec2(-0.196, -0.981)));
    vec2 truss = (grid - 1.15 * eye / max(0.32, view.y)) / vec2(5.6, 5.0);
    float chord = max(skyLine(truss.x, 0.032), skyLine(truss.y, 0.028));
    float web = max(skyLine(truss.x + truss.y, 0.016), skyLine(truss.x - truss.y, 0.016));
    float steel = max(chord, 0.60 * web);
    float frame = max(skyLine(grid.x / 2.8, 0.029), skyLine(grid.y / 2.5, 0.030));
    float grazing = 1.0 - clamp(dot(view, n), 0.0, 1.0);
    float glint = pow(max(0.0, dot(reflect(-view, n), uKeyDir)), 48.0);
    vec3 glazing = mix(vec3(0.054, 0.16, 0.22), vec3(0.34, 0.52, 0.68), grazing);
    glazing = mix(glazing, vec3(0.42, 0.53, 0.59), steel * 0.78);
    glazing = mix(glazing + 0.38 * glint, vec3(0.055, 0.073, 0.089), frame);
    float seam = max(skyLine(site.x / 2.8, 0.022), skyLine(site.y / 5.0, 0.023));
    vec3 zinc = vec3(0.32, 0.37, 0.42) * (1.0 - 0.42 * seam);
    vec3 cladding = mix(mix(zinc, glazing, canopy), vec3(0.56, 0.59, 0.62), curb);
    // Downlights pool beneath the truss nodes, behind the dark steel.
    vec2 delta = (fract(truss + 0.5) - 0.5) * vec2(5.6, 5.0);
    float pool = exp(-0.53 * dot(delta, delta));
    float aisle = skyLine(truss.x / 4.0, 0.065);
    float fixture = mix(0.52, 1.0, hash21(floor(truss + 0.5)));
    float far = smoothstep(0.18, 0.65, fwidth(truss.x) + fwidth(truss.y));
    pool = mix(pool, 0.21, far);
    vec3 light = vec3(0.034, 0.059, 0.085) + vec3(0.30, 0.19, 0.09) * pool * mix(fixture, 0.76, far);
    light += vec3(0.05, 0.075, 0.105) * aisle;
    light *= (1.0 - 0.78 * steel) * (1.0 - 0.80 * frame);
    light = mix(vec3(0.009, 0.014, 0.022) * (1.0 - seam), light, canopy);
    albedo = mix(albedo, cladding, roof);
    reflection *= 1.0 - roof;
    emissive = mix(emissive, (light + 0.084 * curb) * uLights, roof);
  }
`;
