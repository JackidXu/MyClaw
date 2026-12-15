import React, { useState } from 'react';

import { SkinAssetSlot } from '../../../shared/skin/constants';
import { useSkinAsset } from '../../providers/SkinProvider';

interface HomeSkinEmblemProps {
  className?: string;
}

const HomeSkinEmblem: React.FC<HomeSkinEmblemProps> = ({ className }) => {
  const assetUrl = useSkinAsset(SkinAssetSlot.HomeEmblem);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shouldUseSkinAsset = Boolean(assetUrl && failedUrl !== assetUrl);
  const imageClassName = [
    className,
    shouldUseSkinAsset ? 'rounded-xl object-cover' : undefined,
  ].filter(Boolean).join(' ');

  if (shouldUseSkinAsset && assetUrl) {
    return (
      <img
        src={assetUrl}
        alt="HeyClaw"
        draggable={false}
        onError={() => setFailedUrl(assetUrl)}
        className={imageClassName}
      />
    );
  }

  return (
    <div
      className={[
        'bg-gradient-to-br from-[var(--lobster-primary)] to-[var(--lobster-primary-hover)] text-white flex items-center justify-center select-none',
        className,
      ].filter(Boolean).join(' ')}
      aria-label="HeyClaw"
    >
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M13 7 9 13h4l-1 4 4-6h-4l1-4Z" />
      </svg>
    </div>
  );
};

export default HomeSkinEmblem;
