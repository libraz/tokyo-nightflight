/**
 * @file The kind of device the page runs on, decided once at load.
 */

/**
 * Touch is the main input: phones and tablets. Their browsers also hold a tab to far
 * less memory and GPU time than a desktop's.
 */
export const touchFirst = window.matchMedia('(pointer: coarse)').matches;
