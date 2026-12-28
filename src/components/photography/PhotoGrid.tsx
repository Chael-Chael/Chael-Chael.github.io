'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { PiCaretLeft, PiCaretRight, PiX } from 'react-icons/pi';
import type { Photo } from '@/types/photography';
import styles from './PhotoGrid.module.css';

const full = (photo: Photo) => `/images/photography/${photo.id}.webp`;
const thumb = (photo: Photo) => `/images/photography/${photo.id}-thumb.webp`;

/**
 * Rows of photos at one height, none cropped. A click opens the photo large; arrow keys step through.
 * `justify` stretches the last row to the full width too, for a set picked to fill it.
 */
export default function PhotoGrid({ photos, justify }: { photos: Photo[]; justify?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <>
      <div className={`${styles.grid} ${justify ? '' : styles.ragged}`}>
        {photos.map((photo, index) => (
          <button
            className={styles.cell}
            type="button"
            key={photo.id}
            style={{ '--ratio': photo.width / photo.height } as CSSProperties}
            onClick={() => setOpen(index)}
          >
            <img src={thumb(photo)} alt={`${photo.title}, ${photo.place}`} width={photo.width} height={photo.height} loading="lazy" decoding="async" />
            {photo.award && (
              <span className={styles.award} title={photo.award}>
                {photo.award.split(',')[0]}
              </span>
            )}
          </button>
        ))}
      </div>
      {open !== null && <Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

interface LightboxProps {
  photos: Photo[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}

/** A modal <dialog>: the top layer escapes the column's transform, and focus and Esc come with it. */
function Lightbox({ photos, index, onIndex, onClose }: LightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const photo = photos[index];
  const step = (by: number) => onIndex((index + by + photos.length) % photos.length);

  useEffect(() => {
    // no close() on the way out: it would fire onClose, and unmounting takes the dialog down anyway
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);

  // the neighbours are ready by the time an arrow is pressed
  useEffect(() => {
    for (const by of [1, -1]) new Image().src = full(photos[(index + by + photos.length) % photos.length]);
  }, [photos, index]);

  return (
    <dialog
      className={styles.lightbox}
      ref={dialogRef}
      aria-label={photo.title}
      onClose={onClose}
      onClick={(event) => { if (!(event.target as Element).closest('button, img, figcaption')) onClose(); }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') step(1);
        if (event.key === 'ArrowLeft') step(-1);
      }}
    >
      <figure className={styles.stage}>
        <img
          key={photo.id}
          src={full(photo)}
          alt={photo.title}
          width={photo.width}
          height={photo.height}
          style={{ '--ratio': photo.width / photo.height, backgroundImage: `url(${thumb(photo)})` } as CSSProperties}
        />
        <figcaption>
          <strong>{photo.title}</strong>
          <span>{photo.place}</span>
          {photo.award && <span>{photo.award}</span>}
        </figcaption>
      </figure>
      <button className={styles.close} type="button" onClick={onClose} aria-label="Close"><PiX aria-hidden="true" /></button>
      {photos.length > 1 && <>
        <button className={styles.previous} type="button" onClick={() => step(-1)} aria-label="Previous photo"><PiCaretLeft aria-hidden="true" /></button>
        <button className={styles.next} type="button" onClick={() => step(1)} aria-label="Next photo"><PiCaretRight aria-hidden="true" /></button>
      </>}
    </dialog>
  );
}
