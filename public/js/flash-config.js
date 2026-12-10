// Owner switches for the flash scene (public/js/flash.js, played when you pay Roxie on Pell Avenue).
// See README "Owner notes: the flash scene".
export const FLASH = {
  // The red "PAID IN FULL" stamp bar across Roxie's chest (<g id="flash-censor">). The owner switched it off;
  // set it back to true to bring the stamp back.
  censor: false,
  // Optional image for the reveal layer (<g id="flash-reveal" data-layer="reveal">), clipped to the torso area.
  // The client probes this path once per visit and also tries the same name as .webp, .png and .jpg; while no file
  // is there, the plain skin-tone shape is drawn. Set to '' to never look for one.
  revealImage: '/assets/art/flash-reveal.webp'
};
