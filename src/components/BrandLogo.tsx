import React from 'react';

interface BrandLogoProps {
  variant?: 'full' | 'mark';
  className?: string;
}

const LOGO_SRC = '/assets/aistudio/Dr.Connect_Logo_0c7141e3.png';

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'full',
  className = '',
}) => {
  if (variant === 'mark') {
    return (
      <span
        className={`relative inline-block aspect-square overflow-hidden select-none ${className}`}
      >
        <img
          src={LOGO_SRC}
          alt="Dr.Connect"
          className="pointer-events-none absolute -top-[142.9%] -left-[64.3%] h-auto w-[385%] max-w-none select-none mix-blend-multiply"
        />
      </span>
    );
  }

  return (
    <span
      className={`relative inline-block aspect-[17/7] overflow-hidden select-none ${className}`}
    >
      <img
        src={LOGO_SRC}
        alt="Dr.Connect"
        className="pointer-events-none absolute -top-[131.4%] -left-[22.4%] h-auto w-[149%] max-w-none select-none mix-blend-multiply"
      />
    </span>
  );
};
