// Adds a photo to the photography page, or replaces one that has the same id.
//
//   node scripts/add-photo.mjs <image> <id>
//   -> public/images/photography/<id>.webp        shown in the lightbox
//   -> public/images/photography/<id>-thumb.webp  shown in the grid
//
// Prints the entry to paste under a series in content/photography.toml. EXIF (GPS included) is dropped.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const [source, id] = process.argv.slice(2);
if (!source || !/^[a-z0-9-]+$/.test(id ?? '')) {
  console.error('Usage: node scripts/add-photo.mjs <image> <id>   (id: lowercase letters, digits, dashes)');
  process.exit(1);
}

const dir = path.join(process.cwd(), 'public', 'images', 'photography');
fs.mkdirSync(dir, { recursive: true });

const save = (name, height, quality) => sharp(source)
  .rotate()
  .resize({ height, withoutEnlargement: true })
  .webp({ quality, effort: 6 })
  .toFile(path.join(dir, `${name}.webp`));

const { width, height } = await save(id, 1600, 84);
await save(`${id}-thumb`, 560, 76);

console.log(`[[series.photos]]\nid = "${id}"\ntitle = ""\nplace = ""\nwidth = ${width}\nheight = ${height}\n`);
