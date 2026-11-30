import React, { useState } from 'react';
import type { Doctor } from '../types/clinic';

export const DOCTOR_PORTRAIT_MAP: Record<string, string> = {
  'doc-ananya': '/src/assets/images/doctor_ananya_rao_1796021566762.jpg',
  'doc-vikram': '/src/assets/images/doctor_vikram_sethi_1796021566388.jpg',
  'doc-meera': '/src/assets/images/doctor_meera_krishnan_1796021567680.jpg',
  'doc-arjun': '/src/assets/images/doctor_arjun_kulkarni_1796021567842.jpg',
  'doc-priya': '/src/assets/images/doctor_priya_nair_1796021568488.jpg',
  'doc-kabir': '/src/assets/images/doctor_kabir_malhotra_1796021568942.jpg',
};

const FALLBACK_SURFACE: Record<string, string> = {
  teal: 'bg-[#E8F3F0] text-[#0D6E5C]',
  sky: 'bg-[#ECF2FA] text-[#1E4F91]',
  indigo: 'bg-[#EEEEF9] text-[#4338CA]',
  amber: 'bg-[#F8F1E4] text-[#9A4D09]',
  emerald: 'bg-[#EAF4EE] text-[#156C47]',
};

interface DoctorAvatarProps {
  doctor: Pick<Doctor, 'id' | 'name' | 'initials' | 'tone'>;
  sizeClass?: string;
}

export const DoctorAvatar: React.FC<DoctorAvatarProps> = ({
  doctor,
  sizeClass = 'h-12 w-12',
}) => {
  const [imgError, setImgError] = useState(false);
  const src = DOCTOR_PORTRAIT_MAP[doctor.id];

  if (!src || imgError) {
    return (
      <div
        className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-xl border border-black/5 font-display text-xs font-semibold ${
          FALLBACK_SURFACE[doctor.tone] || FALLBACK_SURFACE.teal
        }`}
        aria-hidden="true"
      >
        {doctor.initials}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={doctor.name}
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${sizeClass} shrink-0 rounded-xl border border-black/5 object-cover object-top bg-[#ECEEED]`}
    />
  );
};
