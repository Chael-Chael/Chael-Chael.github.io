'use client';

import { PiCamera } from 'react-icons/pi';
import FlowShell, { FlowSection } from '@/components/flow/FlowShell';
import type { PhotoSeries } from '@/types/photography';
import PhotoGrid from './PhotoGrid';

export default function PhotographyPage({ title, series, barKey }: { title: string; series: PhotoSeries[]; barKey: string }) {
  const count = series.reduce((total, { photos }) => total + photos.length, 0);
  return (
    <FlowShell lead={title} title={title} icon={PiCamera} aside={`${count} photos`} barKey={barKey} wide>
      {series.map(({ title: name, photos }) => (
        <FlowSection key={name} title={name} count={photos.length}>
          <PhotoGrid photos={photos} />
        </FlowSection>
      ))}
    </FlowShell>
  );
}
