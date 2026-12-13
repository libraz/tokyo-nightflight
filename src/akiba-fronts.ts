import { frontage } from './frontage.ts';

export const ARCADE_HOST_ID = 'bldg_fb457a89-648c-4663-b889-1fd1e293ec53';
export const ELECTRONICS_HOST_ID = 'bldg_08078d96-8a5d-4129-8bec-75c35022e106';

// Measured sign spans run left to right from the street, 45 cm off each wall.
export const arcadePoint = frontage(1721.18, -2874.95, 1722.5, -2894.31);
export const electronicsPoint = frontage(1756.72, -2869.26, 1755.64, -2854.68);
