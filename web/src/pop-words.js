import { emojiFor, plainWord, POP_WORDS } from '../../server/emoji-words.js';

export { emojiFor, plainWord, POP_WORDS };
export { ALL_EMOJI, emojiId } from '../../server/emoji-words.js';

// Draws an emoji to a see-through PNG, so it can be used like any picture.
export function emojiPicture(emoji) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 320;
  const context = canvas.getContext('2d');
  context.font = '250px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.shadowColor = 'rgba(0,0,0,0.45)';
  context.shadowBlur = 18;
  context.fillText(emoji, 160, 175);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
