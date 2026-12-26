export interface Photo {
  id: string;
  title: string;
  place: string;
  award?: string;
  width: number;
  height: number;
}

export interface PhotoSeries {
  title: string;
  photos: Photo[];
}
