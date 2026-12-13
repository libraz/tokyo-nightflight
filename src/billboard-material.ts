/** Animated digital ads for the surveyed building façades. */

import * as THREE from 'three';
import type { SharedUniforms } from './environment.ts';
import { drawNeonSign } from './neon-art.ts';
import { ATMOSPHERE_GLSL } from './shader-chunks.ts';

const PANEL_WIDTH = 512;
const PANEL_HEIGHT = 288;
const CELL_WIDTH = 528;
const GUTTER = 8;
const ATLAS_COLUMNS = 6;
const ATLAS_WIDTH = CELL_WIDTH * ATLAS_COLUMNS;
const ATLAS_HEIGHT = PANEL_HEIGHT + GUTTER * 2;
const BANNER_ATLAS_WIDTH = 1056;
const BANNER_ATLAS_HEIGHT = 240;
const NEON_COLUMNS = 5;
const NEON_CELL_WIDTH = 504;
const NEON_CELL_HEIGHT = 216;
const NEON_ATLAS_WIDTH = NEON_COLUMNS * NEON_CELL_WIDTH;
const NEON_ATLAS_HEIGHT = 2 * NEON_CELL_HEIGHT;

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function fillGradient(
  ctx: CanvasRenderingContext2D,
  stops: readonly [number, string][],
): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function drawSoda(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = fillGradient(ctx, [
    [0, '#041c30'],
    [0.52, '#087c91'],
    [1, '#f05d69'],
  ]);
  ctx.fillRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  ctx.fillStyle = '#66dbd2';
  ctx.beginPath();
  ctx.arc(398, 100, 103, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd28a';
  ctx.beginPath();
  ctx.arc(398, 100, 77, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#075469';
  ctx.beginPath();
  ctx.ellipse(406, 182, 53, 85, -0.23, 0, Math.PI * 2);
  ctx.fill();
  roundedRect(ctx, 350, 100, 72, 155, 17);
  ctx.fillStyle = fillGradient(ctx, [
    [0, '#d2fff0'],
    [0.48, '#44c8bd'],
    [1, '#168394'],
  ]);
  ctx.fill();
  ctx.fillStyle = '#e8ffff';
  ctx.fillRect(363, 96, 46, 10);
  ctx.fillRect(363, 250, 46, 9);
  ctx.fillStyle = '#e84669';
  ctx.font = '900 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SORA', 386, 178);
  ctx.fillStyle = '#f5fbf4';
  ctx.textAlign = 'left';
  ctx.font = '800 60px system-ui, sans-serif';
  ctx.fillText('SORA', 33, 112);
  ctx.font = '700 23px system-ui, sans-serif';
  ctx.fillText('青空を、ひとくち。', 37, 154);
  ctx.fillStyle = '#e7fffa';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText('CITRUS SPARKLING  /  350 ml', 39, 181);
  roundedRect(ctx, 39, 207, 127, 34, 16);
  ctx.fillStyle = '#ffdb94';
  ctx.fill();
  ctx.fillStyle = '#073b4a';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText('夏季限定', 57, 229);
}

function drawTravel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = fillGradient(ctx, [
    [0, '#18234e'],
    [0.53, '#fa8a6f'],
    [1, '#ffd294'],
  ]);
  ctx.fillRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  ctx.fillStyle = '#ffe3a1';
  ctx.beginPath();
  ctx.arc(376, 85, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#a75277';
  ctx.beginPath();
  ctx.moveTo(152, 191);
  ctx.lineTo(281, 84);
  ctx.lineTo(400, 194);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#274d72';
  ctx.beginPath();
  ctx.moveTo(227, 190);
  ctx.lineTo(341, 111);
  ctx.lineTo(484, 207);
  ctx.lineTo(484, 232);
  ctx.lineTo(227, 232);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#267c91';
  ctx.fillRect(0, 197, 512, 91);
  ctx.fillStyle = '#f9d1a0';
  ctx.fillRect(0, 195, 512, 4);
  ctx.fillStyle = '#f4f0df';
  roundedRect(ctx, 297, 215, 220, 36, 12);
  ctx.fill();
  ctx.fillStyle = '#122c4a';
  ctx.fillRect(320, 221, 120, 10);
  ctx.fillStyle = '#72c4cb';
  ctx.fillRect(325, 223, 31, 6);
  ctx.fillRect(361, 223, 31, 6);
  ctx.fillStyle = '#ec7868';
  ctx.beginPath();
  ctx.arc(463, 247, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff8e8';
  ctx.font = '800 42px system-ui, sans-serif';
  ctx.fillText('海まで、32分。', 28, 73);
  ctx.font = '700 19px system-ui, sans-serif';
  ctx.fillText('週末は、風の向こうへ。', 32, 107);
  ctx.fillStyle = '#14284a';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText('TOKYO BAY  /  直通', 33, 133);
}

function drawMusic(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = fillGradient(ctx, [
    [0, '#130d35'],
    [0.52, '#482176'],
    [1, '#132344'],
  ]);
  ctx.fillRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  ctx.save();
  ctx.translate(354, 144);
  ctx.rotate(-0.28);
  ctx.strokeStyle = '#e9ff75';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let i = 0; i < 27; i++) {
    const x = -166 + i * 13;
    const h = 18 + ((i * 47) % 84);
    ctx.moveTo(x, -h / 2);
    ctx.lineTo(x, h / 2);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#ef4fce';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(401, 128, 81, -0.6, 2.65);
  ctx.stroke();
  ctx.fillStyle = '#edf1ff';
  ctx.textAlign = 'left';
  ctx.font = '900 68px system-ui, sans-serif';
  ctx.fillText('NIGHT', 28, 91);
  ctx.fillStyle = '#e9ff75';
  ctx.fillText('SHIFT', 30, 157);
  ctx.fillStyle = '#f5eaff';
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText('CITY SOUND FESTIVAL', 35, 193);
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('10.18  —  WAREHOUSE 06', 36, 225);
  ctx.fillStyle = '#f566d3';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText('TOKYO  /  OPEN 20:00', 37, 252);
}

function drawRun(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = fillGradient(ctx, [
    [0, '#f2aa78'],
    [0.49, '#dc6458'],
    [1, '#40253f'],
  ]);
  ctx.fillRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  ctx.fillStyle = '#332642';
  ctx.beginPath();
  ctx.moveTo(197, 218);
  ctx.lineTo(268, 129);
  ctx.lineTo(426, 124);
  ctx.lineTo(481, 211);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f1ead8';
  ctx.beginPath();
  ctx.moveTo(184, 206);
  ctx.lineTo(250, 198);
  ctx.lineTo(280, 183);
  ctx.lineTo(393, 186);
  ctx.lineTo(482, 215);
  ctx.lineTo(477, 230);
  ctx.lineTo(253, 235);
  ctx.lineTo(203, 225);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ef6458';
  ctx.beginPath();
  ctx.moveTo(287, 194);
  ctx.lineTo(386, 194);
  ctx.lineTo(438, 212);
  ctx.lineTo(273, 213);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#edf0d5';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(267, 220);
  ctx.lineTo(327, 220);
  ctx.lineTo(345, 200);
  ctx.stroke();
  ctx.fillStyle = '#fff4dd';
  ctx.textAlign = 'left';
  ctx.font = '900 71px system-ui, sans-serif';
  ctx.fillText('RUN', 31, 103);
  ctx.fillStyle = '#ffe987';
  ctx.font = '900 35px system-ui, sans-serif';
  ctx.fillText('LIGHTER', 36, 146);
  ctx.fillStyle = '#fff4dd';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('街を、朝の色に。', 39, 177);
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText('NEW PACE  /  05:30', 40, 258);
}

function drawMist(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = fillGradient(ctx, [
    [0, '#d8fcf1'],
    [0.57, '#65c9bf'],
    [1, '#277a86'],
  ]);
  ctx.fillRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  ctx.fillStyle = '#f2fff1';
  ctx.beginPath();
  ctx.arc(396, 133, 103, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8bd5ca';
  ctx.beginPath();
  ctx.arc(396, 133, 82, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8fff1';
  ctx.beginPath();
  ctx.moveTo(398, 80);
  ctx.bezierCurveTo(440, 128, 438, 157, 398, 180);
  ctx.bezierCurveTo(358, 157, 356, 128, 398, 80);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(398, 133, 120, -0.7, 2.35);
  ctx.stroke();
  ctx.fillStyle = '#184d57';
  ctx.textAlign = 'left';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.fillText('MIST LAB  /  02', 35, 57);
  ctx.font = '900 50px system-ui, sans-serif';
  ctx.fillText('雨のあとに、', 31, 119);
  ctx.fillStyle = '#f5fff5';
  ctx.font = '900 50px system-ui, sans-serif';
  ctx.fillText('澄んだ肌へ。', 31, 178);
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText('HYDRATING ESSENCE  /  30 ml', 37, 226);
  roundedRect(ctx, 37, 241, 105, 29, 14);
  ctx.fillStyle = '#174a54';
  ctx.fill();
  ctx.fillStyle = '#ecfff1';
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('NEW FORMULA', 49, 261);
}

function drawOrbit(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = fillGradient(ctx, [
    [0, '#090d26'],
    [0.55, '#163c61'],
    [1, '#e66d73'],
  ]);
  ctx.fillRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  for (let i = 0; i < 35; i++) {
    const x = 24 + ((i * 137) % 474);
    const y = 17 + ((i * 73) % 139);
    const radius = i % 7 === 0 ? 2.2 : 1.2;
    ctx.fillStyle = i % 5 === 0 ? '#ffdf9b' : '#e4efff';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#f0a76f';
  ctx.beginPath();
  ctx.arc(390, 143, 91, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d96779';
  ctx.beginPath();
  ctx.arc(416, 136, 76, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#22365a';
  ctx.beginPath();
  ctx.moveTo(0, 226);
  ctx.lineTo(119, 185);
  ctx.lineTo(207, 211);
  ctx.lineTo(305, 177);
  ctx.lineTo(512, 228);
  ctx.lineTo(512, 288);
  ctx.lineTo(0, 288);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f9e5c0';
  ctx.textAlign = 'left';
  ctx.font = '900 57px system-ui, sans-serif';
  ctx.fillText('星の航路', 31, 86);
  ctx.font = '800 23px system-ui, sans-serif';
  ctx.fillText('ORBITAL  /  11.02', 36, 123);
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('劇場公開  —  今夜、宇宙へ。', 38, 268);
}

function drawStationBanner(ctx: CanvasRenderingContext2D): void {
  const width = 512;
  const height = 99;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#071a31');
  gradient.addColorStop(0.55, '#10324a');
  gradient.addColorStop(1, '#194c58');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#eaa967';
  ctx.fillRect(0, 0, 5, height);
  ctx.strokeStyle = 'rgba(94, 185, 193, 0.18)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(329 + i * 32, 0);
    ctx.lineTo(390 + i * 32, height);
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8f2df';
  ctx.font = '900 42px system-ui, sans-serif';
  ctx.fillText('海へ、一直線。', 25, 61);
  ctx.fillStyle = '#8ed9d5';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText('BAY ROUTE', 371, 34);
  ctx.fillStyle = '#ffc779';
  ctx.font = '900 27px system-ui, sans-serif';
  ctx.fillText('5 MIN', 371, 70);
  ctx.fillStyle = 'rgba(232, 203, 155, 0.72)';
  ctx.fillRect(25, 79, 303, 2);
}

function drawCoffeeBanner(ctx: CanvasRenderingContext2D): void {
  const width = 512;
  const height = 211;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#171a35');
  gradient.addColorStop(0.56, '#29213e');
  gradient.addColorStop(1, '#543347');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#e8b871';
  ctx.beginPath();
  ctx.arc(397, 100, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3a2a40';
  ctx.beginPath();
  ctx.arc(397, 100, 68, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e8b871';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(351, 133);
  ctx.lineTo(424, 133);
  ctx.quadraticCurveTo(418, 163, 388, 163);
  ctx.lineTo(367, 163);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(424, 140);
  ctx.quadraticCurveTo(444, 136, 437, 153);
  ctx.quadraticCurveTo(432, 160, 421, 158);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(373, 117);
  ctx.bezierCurveTo(359, 102, 386, 98, 373, 82);
  ctx.moveTo(394, 116);
  ctx.bezierCurveTo(380, 101, 407, 97, 394, 80);
  ctx.stroke();
  ctx.fillStyle = '#f5eddf';
  ctx.textAlign = 'left';
  ctx.font = '900 51px system-ui, sans-serif';
  ctx.fillText('月待ち珈琲', 24, 84);
  ctx.fillStyle = '#f1c47e';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('夜を、ひと息。', 29, 126);
  ctx.fillStyle = '#e2d5d1';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText('AFTER HOURS  /  22:00', 31, 167);
  ctx.fillStyle = '#bd8292';
  ctx.fillRect(31, 184, 208, 3);
}

function createAdAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = ATLAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is required for billboard ads');
  const designs = [drawSoda, drawTravel, drawMusic, drawRun, drawMist, drawOrbit];
  for (let i = 0; i < designs.length; i++) {
    ctx.save();
    ctx.translate(i * CELL_WIDTH + GUTTER, GUTTER);
    designs[i](ctx);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  return texture;
}

function createBannerAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = BANNER_ATLAS_WIDTH;
  canvas.height = BANNER_ATLAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is required for billboard banners');
  ctx.fillStyle = '#080d18';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(8, 72);
  drawStationBanner(ctx);
  ctx.restore();
  ctx.save();
  ctx.translate(536, 8);
  drawCoffeeBanner(ctx);
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  return texture;
}

function createNeonAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = NEON_ATLAS_WIDTH;
  canvas.height = NEON_ATLAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is required for street signs');
  for (let style = 4; style <= 13; style++) {
    const atlasIndex = style - 4;
    const x = (atlasIndex % NEON_COLUMNS) * NEON_CELL_WIDTH;
    const y = Math.floor(atlasIndex / NEON_COLUMNS) * NEON_CELL_HEIGHT;
    ctx.save();
    ctx.translate(x + 8, y + 8);
    drawNeonSign(ctx, style);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  return texture;
}

const vertexShader = /* glsl */ `
attribute float aSeed;
attribute float aBanner;
attribute float aAspect;
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
varying float vDistance;
varying float vBanner;
varying float vAspect;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vUv = uv;
  vWorld = world.xyz;
  vSeed = aSeed;
  vBanner = aBanner;
  vAspect = aAspect;
  vec4 view = viewMatrix * world;
  vDistance = length(view.xyz);
  gl_Position = projectionMatrix * view;
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uAdAtlas;
uniform sampler2D uBannerAtlas;
uniform sampler2D uNeonAtlas;
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
varying float vDistance;
varying float vBanner;
varying float vAspect;

${ATMOSPHERE_GLSL}

vec3 sampleAd(float index, vec2 uv) {
  const float stride = 1.0 / 6.0;
  const float insetX = 8.0 / 3168.0;
  const float imageWidth = 512.0 / 3168.0;
  const float insetY = 8.0 / 304.0;
  const float imageHeight = 288.0 / 304.0;
  vec2 art = clamp(uv, 0.0, 1.0);
  vec2 atlasUv = vec2(index * stride + insetX + art.x * imageWidth,
    insetY + art.y * imageHeight);
  return texture2D(uAdAtlas, atlasUv).rgb;
}

vec3 sampleBanner(vec2 uv, float panelAspect) {
  float isCoffee = step(1.5, vBanner);
  float x = mix(8.0, 536.0, isCoffee);
  float bottom = mix(69.0, 21.0, isCoffee);
  float height = mix(99.0, 211.0, isCoffee);
  float artAspect = mix(512.0 / 99.0, 512.0 / 211.0, isCoffee);
  float imageU = (uv.x - 0.5) * (panelAspect / artAspect) + 0.5;
  vec2 artUv = vec2(clamp(imageU, 0.0, 1.0), clamp(uv.y, 0.0, 1.0));
  vec2 atlasUv = (vec2(x, bottom) + vec2(artUv.x * 512.0, artUv.y * height))
    / vec2(1056.0, 240.0);
  return texture2D(uBannerAtlas, atlasUv).rgb;
}

vec3 sampleNeon(float style, vec2 uv, float panelAspect) {
  float index = floor(style + 0.5) - 4.0;
  vec2 cell = vec2(mod(index, ${NEON_COLUMNS}.0), floor(index / ${NEON_COLUMNS}.0));
  vec2 origin = cell * vec2(${NEON_CELL_WIDTH}.0, ${NEON_CELL_HEIGHT}.0) + 8.0;
  bool vertical = panelAspect < 0.8;
  if (vertical) origin.x += 416.0;
  vec2 extent = vec2(vertical ? 72.0 : 400.0, 200.0);
  // Canvas rows run downwards, panel UVs start at the bottom left.
  vec2 art = vec2(uv.x, 1.0 - uv.y);
  vec2 pixel = origin + 0.5 + clamp(art, 0.0, 1.0) * (extent - 1.0);
  vec2 atlasUv = pixel / vec2(${NEON_ATLAS_WIDTH}.0, ${NEON_ATLAS_HEIGHT}.0);
  return texture2D(uNeonAtlas, vec2(atlasUv.x, 1.0 - atlasUv.y)).rgb;
}

vec3 mainArtwork(vec2 uv, float panelAspect) {
  float phase = uTime / 8.0 + vSeed * 6.0;
  float slot = floor(phase);
  float progress = fract(phase);
  float index = mod(slot, 6.0);
  float next = mod(index + 1.0, 6.0);
  float dissolve = smoothstep(0.80, 0.99, progress);
  float imageU = (uv.x - 0.5) * (max(panelAspect, 1.7778) / 1.7778) + 0.5;
  vec2 imageUv = vec2(clamp(imageU, 0.0, 1.0), uv.y);
  vec3 ad = mix(sampleAd(index, imageUv), sampleAd(next, imageUv), dissolve);
  float sideExtension = max(max(-imageU, imageU - 1.0), 0.0);
  ad *= 1.0 - 0.4 * smoothstep(0.0, 0.16, sideExtension);
  return ad * 0.88;
}

vec3 glassInfill(vec2 uv) {
  float reflection = pow(1.0 - abs(uv.x * 2.0 - 1.0), 4.0);
  float upperSheen = 1.0 - smoothstep(0.25, 0.95, uv.y);
  vec3 glass = vec3(0.018, 0.031, 0.049)
    + vec3(0.015, 0.022, 0.030) * reflection * upperSheen;
  float pane = uv.x * 6.0;
  float seamDistance = min(fract(pane), 1.0 - fract(pane)) * (vAspect / 6.0);
  float seam = 1.0 - smoothstep(0.003 - fwidth(seamDistance),
    0.007 + fwidth(seamDistance), seamDistance);
  return mix(glass, glass * 0.38, seam);
}

void main() {
  float aspect = max(vAspect, 0.1);
  float edge = min(min(vUv.x * aspect, (1.0 - vUv.x) * aspect),
    min(vUv.y, 1.0 - vUv.y));
  float edgeAA = fwidth(edge);
  float bezel = 1.0 - smoothstep(0.009 - edgeAA, 0.013 + edgeAA, edge);
  bool glass = vBanner > 2.5 && vBanner < 3.5;
  if (glass) bezel = 0.0;
  vec2 inset = vec2(0.014 / aspect, 0.014);
  vec2 screenUv = (vUv - inset) / (1.0 - 2.0 * inset);
  float screenAspect = aspect * (1.0 - 2.0 * inset.x) / (1.0 - 2.0 * inset.y);
  vec3 bezelColor = vec3(0.0035, 0.006, 0.012);
  float fade = smoothstep(0.015, 0.25, uLights);
  if (vBanner < -0.5) fade = mix(0.68, 1.0, fade);
  if (glass ? uLights <= 0.0 : fade < 0.001) discard;
  vec3 color;
  if (glass) {
    color = glassInfill(vUv);
  } else if (vBanner > 3.5) {
    color = sampleNeon(vBanner, screenUv, screenAspect);
    // Bulbs run along both edges of the pachinko marquee.
    if (vBanner < 4.5 && screenAspect > 0.8) {
      float chase = 0.5 + 0.5 * cos(screenUv.x * 31.416 - 4.0 * uTime + vSeed);
      float trim = 1.0 - smoothstep(0.02, 0.065, abs(abs(screenUv.y - 0.5) - 0.445));
      color += vec3(1.0, 0.64, 0.12) * trim * chase;
    }
  } else if (vBanner > 0.5) {
    color = sampleBanner(screenUv, screenAspect) * 0.86;
  } else {
    color = mainArtwork(screenUv, screenAspect);
  }
  color = mix(color, bezelColor, bezel);
  if (!glass) color *= fade;
  color *= lightFog(vDistance);
  color = mix(color, hazeColor(vWorld), surfaceFog(vDistance));
  gl_FragColor = vec4(color, 1.0);
}
`;

export function createBillboardMaterial(uniforms: SharedUniforms): THREE.ShaderMaterial {
  const atlas = createAdAtlas();
  const bannerAtlas = createBannerAtlas();
  const neonAtlas = createNeonAtlas();
  return new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uAdAtlas: { value: atlas },
      uBannerAtlas: { value: bannerAtlas },
      uNeonAtlas: { value: neonAtlas },
    },
    vertexShader,
    fragmentShader,
    depthTest: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });
}
