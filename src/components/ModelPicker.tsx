import { useEffect, useRef, useState } from 'react';
import { VENDORS, getModel, getVendor } from '../ai/providers';
import type { Vendor } from '../ai/providers';

// Vendor icon: the brand favicon, falling back to a colored monogram if it
// can't be loaded (offline, blocked, or no domain).
function VendorLogo({ vendor, size = 18 }: { vendor: Vendor; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size } as const;
  if (vendor.domain && !failed) {
    return (
      <img
        className="vendor-logo"
        style={style}
        src={`https://icons.duckduckgo.com/ip3/${vendor.domain}.ico`}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className="vendor-logo mono" style={{ ...style, background: vendor.color }} aria-hidden="true">
      {vendor.initial}
    </span>
  );
}

interface ModelPickerProps {
  selectedId: string;
  onSelect: (id: string) => void;
}

export function ModelPicker({ selectedId, onSelect }: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const selModel = getModel(selectedId);
  const selVendor = getVendor(selModel.provider);
  const [activeVendor, setActiveVendor] = useState(selVendor.id);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    setActiveVendor(selVendor.id);
    setOpen((o) => !o);
  };

  const vendor = getVendor(activeVendor);

  return (
    <div className="model-picker" ref={ref}>
      <button
        className="mp-button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Choose vendor and model"
      >
        <VendorLogo vendor={selVendor} size={16} />
        <span className="mp-label">{selModel.label}</span>
        <span className="mp-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <div className="mp-menu" role="dialog" aria-label="Model selector">
          <div className="mp-vendors" role="listbox" aria-label="Vendor">
            {VENDORS.map((v) => (
              <button
                key={v.id}
                className={`mp-vendor${v.id === activeVendor ? ' active' : ''}`}
                onMouseEnter={() => setActiveVendor(v.id)}
                onFocus={() => setActiveVendor(v.id)}
                onClick={() => setActiveVendor(v.id)}
                role="option"
                aria-selected={v.id === activeVendor}
              >
                <VendorLogo vendor={v} />
                <span className="mp-vendor-name">{v.label}</span>
                {v.models.length > 1 && (
                  <span className="mp-arrow" aria-hidden="true">
                    ›
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="mp-models" role="listbox" aria-label="Model">
            <div className="mp-models-head">{vendor.label}</div>
            {vendor.models.map((mm) => (
              <button
                key={mm.id}
                className={`mp-model${mm.id === selectedId ? ' active' : ''}`}
                onClick={() => {
                  onSelect(mm.id);
                  setOpen(false);
                }}
                role="option"
                aria-selected={mm.id === selectedId}
              >
                {mm.label}
                {mm.id === selectedId && (
                  <span className="mp-check" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
