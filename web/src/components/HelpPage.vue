<script setup>
import { ref } from 'vue';

const tab = ref('new');
const TABS = [
  { id: 'new', label: "What's new" },
  { id: 'tutorial', label: 'How to use' },
  { id: 'keys', label: 'Shortcut keys' },
];

const UPDATES = [
  {
    when: 'Latest',
    items: [
      'New name: the app is now called marksm.',
      'Fixed: the Windows download stopped at start-up with "Cannot find module" on other PCs.',
      'Roman Urdu speech model: with Roman captions and Best accuracy, Urdu and Hindi speech is written straight in Roman Urdu by a model trained for it, instead of being heard in Urdu script and changed letter by letter. English words come out in English (flight assistance, not falait asstns), and spellings are the usual ones (kya, tha, wapas).',
      'Captions now match the voice: each word takes its exact time from the speech engine (before, words could show up to 3 seconds early).',
      'Best caption accuracy: a much larger speech model hears Urdu, Hindi and English far better in live streams and uploads. Choose Best or Fast on the Captions step; on noisy game streams Best is often faster too.',
      'Better caption words: for YouTube videos that have captions, marksm uses YouTube\'s own captions again (they hear Hindi and Urdu better); the speech engine listens only when there are none (live streams, uploads) or for Urdu script and English.',
      'Bigger Roman Urdu vocabulary: hundreds more everyday and gaming words are written the usual way (kya, nahi, bahut, yaar, wapas) and English words come out in English (game, mission, flight, stream).',
      'Old streams with no cam: the reel shows the whole game in the middle, with the title above and captions below, instead of a zoomed close-up.',
      'Finds the best stream moments better: screaming and shouting, laughing and jokes, and spicy or heated talk (roasts, drama, swearing, flirting) now count when picking moments.',
      'Auto number of reels: pick Auto under How many reels and marksm makes as many reels as the video has strong moments (about one per 1.5 minutes, up to 8), and skips weak ones.',
      'About 4x faster rendering on PCs with Intel graphics (Quick Sync), at nearly the same quality. If the graphics chip cannot, the processor is used as before.',
      'Face finding reads the picture, sound and scene changes at the same time, so it takes about half as long.',
      'Caption language: Roman Urdu + English (English words stay English), Urdu (اردو script) or English (translated). Urdu captions are now about 15x faster and no longer repeat one line.',
      'Smarter speech: the engine searches more carefully for the right words and no longer gets stuck repeating a phrase.',
      'Auto style now looks at each clip to see how the person is shown (facecam in a corner, talking to camera, or no face) and edits it to match. Each reel shows what it saw.',
      'My library (Settings): add your own game logos, characters and memes with the words that bring them up, plus hype or calm music. Auto style pops your pictures up when their words are said, opens reels with a logo named in the title, and can add your music under each reel.',
      'Reaction text on hype reels: shouted words like "no way", "bro" or "insane" get big meme-style words (NO WAY!!, BROOO!!).',
      'Pop-ups bounce in and fade out smoothly, and common words like "my" or "god" no longer bring up an emoji.',
      'Better post descriptions: where the clip is from, a credit to the creator (name and @handle), and hashtags that start with the creator and the game (like #KaiCenat #gta6) before the general ones.',
      'Captions for live streams and uploads: the speech engine now listens to each reel and writes the captions (Urdu and Hindi as Roman Urdu; Arabic and Persian stay in their own script).',
      'Jobs waiting because YouTube is limiting your connection now have a Try now button, so you do not have to wait for the timer.',
      'Auto style now adds emoji pop-ups by itself when words like fire, money or haha are said (not for podcasts and music). They show in the Editor as a Pop-ups layer you can move or remove.',
      'Cancel buttons: stop a video being made (finished reels are kept), or stop a reel being made again in the Editor (the reel stays as it was).',
      'Remove anything in the Editor: every layer on the timeline has an ✕ (captions, title, texts, pictures, pop-ups, voice, music, watermark, frame, look, fades, progress bar, cut silences). Ctrl+Z brings it back.',
      'Two links at once really run together now: a video YouTube is limiting waits on its own and no longer holds up the others.',
      'Auto style (on by default): marksm detects if the video is a live stream, gaming, podcast, sports, music or someone talking, and whether they talk hyped or calm, then picks the layout (cam on top, game below for gaming), the captions (font, size, animation, effect, colour) and the effects. The reel page shows what was detected.',
      'Hype and gaming reels get impact flashes on shouted words like "no way", "let\'s go" and "bro", and those words are made big.',
      'Two links are now made at the same time, so a queue of videos finishes faster.',
      'When YouTube limits downloads from your connection, the job no longer fails: it waits and tries again by itself (after 10, 20, 40 and 60 minutes), while uploaded videos keep going. Failed jobs have a Try again button.',
      'Prompt bar: type what you want (English or Roman Urdu), like \"5 short gaming reels, yellow captions with bounce\", or tap a suggestion, and the settings are set for you. In New reels and in the Editor.',
      'Caption animations and effects are shown as little moving tiles, so you see each one before you pick it.',
      'Clearer New reels options: every choice is a button in a segmented bar, the chosen one in pink. Fine-tune panels have an icon, a short summary and an arrow.',
      '7 caption animations: Pop, Bounce, Jelly, Flash, Typewriter, Fade in and Still. Pick one on the Captions step or in the Editor.',
      '4 new caption effects: Box highlight, Glitch, Retro 3D and Thick outline.',
      'Fresh look for My reels (search, counts, Download all, compact cards), Help, Settings and the upload area (drag and drop in the Editor too), and a deep plum background with pink light and a dot grid.',
      'New reels step cards: each step shows what you picked there, a tick when done, and a pink line that fills as you go. Style cards have icons, and the chosen card gets a tick.',
      'Bolder design: sticker-style headings, a moving strip of features, a tilted phone preview with stickers, and pages that slide in.',
      'Less scrolling: the Editor fits on one screen; its tools scroll inside the panel while the previews and the save bar stay in view.',
      'New look: deeper black with soft pink light, fine grain, a see-through top bar that stays at the top, and lit cards and buttons.',
      'Cleaner New reels screen: a Paste button, YouTube and Facebook links checked as you type, options in clear cards, and a one-line summary of what you will get.',
      'Easier editor: Undo and Redo (Ctrl+Z, Ctrl+Y), Ctrl+S to save, a save bar that stays on screen showing if you have unsaved changes, and tabs that stay at the top while you scroll.',
      'The editor warns you before closing the page with unsaved changes.',
      'Refine captions (Editor, Captions tab): fixes Roman Urdu spellings (kia to kya, hy to hai), removes [Music] tags, joins repeated words and moves each word to when the voice actually says it.',
      'Captions learn from you: words you fix by hand are remembered and fixed by themselves in your next reels.',
      'Pop-ups when words are said: in Pictures, press Add pop-ups and an emoji pops up the moment someone says fire, money, haha, pyar, khana and more.',
      'Your own picture for any word: type a word, pick a picture, and it pops up every time that word is said.',
      'New Editor screen (Editor in the menu): open any reel with every tool on one page.',
      'Edit raw videos: upload your own video in the Editor and edit it like a reel.',
      'Text layers: add as many texts as you want, drag them on the preview, pick colour, size and pop or fade.',
      'Pictures and objects: add PNG, JPG or WebP images on top of the reel, move, resize and set opacity.',
      'Effects: colour looks (Vivid, Warm, Cool, B&W, Vintage, Drama) and fade in / fade out.',
      'Layers timeline: see every layer (video, captions, title, texts, pictures, voice, music, watermark) and drag bars to change when they show.',
      'Edit reel: drag the title anywhere on the preview, change its size, and change the caption size (Medium, Big, Huge).',
      'Better Roman Urdu captions: English words come out in English (time, please, website), and Urdu words are spelled the usual way (zindagi, zaroori, sirf, bhai, chahiye).',
      'Streams that ended recently (still being processed by YouTube) are scanned the fast way, in minutes instead of hours.',
      'Downloads from YouTube fetch 8 pieces at a time, so long videos come in faster.',
      'Edits are ready much faster: a 4K top + bottom edit went from about 10 minutes to about 1 minute, and the card shows its progress.',
      'Gaming stream template now always makes camera on top and the 16:9 game below, even when no facecam is found.',
      'Whole stream scans are 2 to 3 times faster: long streams are sampled, and downloads speed up on their own.',
      'Scanning shows how much of the stream has been heard and about how long is left.',
      'Faster: two reels now render at the same time, so a 3-reel job finishes about twice as fast.',
      'Live streams: new "Whole stream" choice searches everything YouTube still keeps (often hours), not just the last minutes.',
      'Fonts are now right on the Captions step, each shown in its own style, with search for every Google Font.',
      'Change the caption font of any finished reel in Edit reel → Captions.',
      'Remove silences: quiet gaps are cut so reels move fast (Finish step, or Edit reel → Look & extras).',
      'Progress bar along the bottom of the reel, in any colour.',
      'Background music: add your own track in Edit reel → Sound & voice. It loops and gets quieter while someone talks.',
      'Cover maker: pick a moment, add big text, and download a thumbnail for each reel.',
      'Download all: every reel of a video, with its title and caption, in one ZIP.',
    ],
  },
  {
    when: 'November 2026',
    items: [
      'Step-by-step maker: Video, Reel style, Captions, Finish.',
      'Reel templates and caption templates, and you can save your own.',
      'Frames: border, neon glow, boxed and cinema bars, in any colour.',
      'Caption effects: neon glow, fire and soft shadow, with Neon glow and Fire caption templates.',
      'Better titles: repeated words and filler are skipped.',
      'Upload your own video, or turn a short video into one whole reel.',
      'Edit reel: trim, change the video sound, add your own text read by a voice, fix or remove captions.',
      'Captions follow the language actually spoken, even on dubbed videos.',
      'Post or schedule reels on your YouTube channel.',
      'Popular fonts are ready instantly.',
    ],
  },
  {
    when: 'Earlier',
    items: [
      'Viral moment picking from reactions, comments, chat and replays.',
      'Facecam on top with the 16:9 game below, and free crop boxes.',
      'Text watermark you can drag, with opacity.',
      '4K reels from 4K videos, and live stream support.',
    ],
  },
];

const STEPS = [
  { title: 'Add a video', text: 'Paste one or more YouTube or Facebook Reel links, or switch to Upload a video and choose a file from your computer.' },
  { title: 'Pick how many reels and how long', text: 'Choose 1 to 5 reels and a length. Whole video keeps all of a short video as one reel.' },
  { title: 'Choose a reel style', text: 'Talking head follows the speaker, Gaming stream puts the facecam on top, Sports follows the play. Add a frame if you like.' },
  { title: 'Choose captions', text: 'Pick a caption template, or No captions. Fine-tune the font, colours and position, and drag the caption on the preview.' },
  { title: 'Finish', text: 'Add a watermark, tick that you have the rights, and press Make reels.' },
  { title: 'Edit and post', text: 'Each finished reel has Edit reel (crop, captions, look, music, voice, trim), Cover for a thumbnail, and Post to YouTube. Download all gets every reel at once.' },
];

const KEYS = [
  ['Ctrl + Enter', 'Make reels (from any step)'],
  ['/', 'Jump to the link box'],
  ['N', 'Start new reels'],
  ['R', 'Open My reels'],
  ['?', 'Open this help'],
  ['Esc', 'Close the reel editor'],
  ['Space', 'Play or pause the video in the editor'],
  ['Ctrl + Z', 'Undo the last change in the editor'],
  ['Ctrl + Y', 'Redo (also Ctrl + Shift + Z)'],
  ['Ctrl + S', 'Save the edit and render the reel'],
  ['← →', 'Move the crop (when the crop area is selected)'],
  ['↑ ↓ ← →', 'Move a top or bottom box (when it is selected)'],
];
</script>

<template>
  <section class="help">
    <header class="page-head">
      <div>
        <h1 class="page-title"><span>Help</span> &amp; tips</h1>
        <p class="page-sub">What is new, how to make great reels, and every shortcut key.</p>
      </div>
    </header>
    <nav class="edit-tabs help-tabs" aria-label="Help sections">
      <button v-for="item in TABS" :key="item.id" type="button" :class="{ on: tab === item.id }" :aria-pressed="tab === item.id" @click="tab = item.id">
        {{ item.label }}
      </button>
    </nav>

    <div v-if="tab === 'new'" class="help-body">
      <article v-for="(update, index) in UPDATES" :key="update.when" :class="{ latest: index === 0 }">
        <h2>{{ update.when }}</h2>
        <ul>
          <li v-for="item in update.items" :key="item">{{ item }}</li>
        </ul>
      </article>
    </div>

    <ol v-else-if="tab === 'tutorial'" class="help-body tutorial">
      <li v-for="(step, index) in STEPS" :key="step.title">
        <b>{{ index + 1 }}</b>
        <div>
          <h2>{{ step.title }}</h2>
          <p>{{ step.text }}</p>
        </div>
      </li>
    </ol>

    <table v-else class="help-body keys">
      <tbody>
        <tr v-for="[key, action] in KEYS" :key="key">
          <th scope="row"><kbd>{{ key }}</kbd></th>
          <td>{{ action }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>
