import { RotateCcw, X } from 'lucide-react';
import { PhotoPickerButton } from '@/components/PhotoPickerButton';

export interface FailedPhotoView {
  url: string;
  photoIndex?: number;
}

/**
 * A checklist photo whose upload failed. It is shown only here: it is not a
 * saved photo, is never written to the database, and does not count as done.
 */
export function FailedPhotoNotice({
  photo,
  uploading,
  onRetry,
  onRetake,
  onRemove,
}: {
  photo: FailedPhotoView;
  uploading?: boolean;
  onRetry: () => void;
  onRetake: (file: File) => void;
  onRemove: () => void;
}) {
  return (
    <div role="alert" data-testid="failed-photo-notice" className="space-y-2 rounded-xl border-2 border-destructive/60 bg-destructive/5 p-3">
      <div className="flex items-center gap-3">
        <img src={photo.url} alt="Photo that did not upload" className="h-20 w-20 shrink-0 rounded-lg border object-cover opacity-80" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-destructive">Not uploaded</div>
          <div className="text-sm text-muted-foreground">
            This photo{photo.photoIndex !== undefined ? ` (photo ${photo.photoIndex + 1})` : ''} did not upload. Tap Retry to send this same photo again.
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onRetry}
          disabled={uploading}
          className="flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-60"
        >
          {uploading ? 'Uploading…' : 'Retry'}
        </button>
        <PhotoPickerButton direct="camera" onFileSelected={onRetake} className="block w-full">
          <span className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-medium">
            <RotateCcw className="h-4 w-4" />Retake
          </span>
        </PhotoPickerButton>
      </div>
      <button type="button" onClick={onRemove} disabled={uploading} className="flex h-11 w-full items-center justify-center gap-1.5 text-sm font-medium text-muted-foreground disabled:opacity-60">
        <X className="h-4 w-4" />Remove this photo
      </button>
    </div>
  );
}
