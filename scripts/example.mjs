// tiny example: turns a few lines of JS into Flowlab blocks
// run: node scripts/example.mjs > blocks.json
import { actor } from './actor.mjs';

const player = actor({});

player.on('damage', s => {
  s.set('hp', 'Math.max(0, A - B)', ['hp', 'hit']);
});

console.log(JSON.stringify(player.done()));
