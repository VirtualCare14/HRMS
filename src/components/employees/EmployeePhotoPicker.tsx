import React, { useRef, useState } from "react";
import { Camera, Link2, Trash2, Upload } from "lucide-react";
import { Avatar, inputClass } from "../ui/Primitives.tsx";

async function resizeImageToDataUrl(file: File, maxSize = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image format"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const minSide = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - minSide) / 2);
        const sy = Math.max(0, (img.height - minSide) / 2);
        const targetSize = Math.min(maxSize, minSide);
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result || ""));
          return;
        }
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export const EmployeePhotoPicker: React.FC<{
  name: string;
  value: string;
  onChange: (nextUrl: string) => void;
  onError?: (msg: string) => void;
}> = ({ name, value, onChange, onError }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [processing, setProcessing] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      onError?.("Please select a valid image file (PNG, JPG, WebP).");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      onError?.("Image file must be under 8 MB.");
      return;
    }
    setProcessing(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256);
      onChange(dataUrl);
    } catch (err: any) {
      onError?.(err?.message || "Could not process selected photo");
    } finally {
      setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/70 via-white to-amber-50/40 p-3.5 space-y-3">
      <div className="flex items-center gap-3.5">
        <div className="relative shrink-0">
          <div className="p-0.5 rounded-2xl ring-2 ring-orange-300/80 bg-white shadow-xs">
            <Avatar src={value || null} name={name || "New Employee"} size="lg" />
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-orange-600 hover:bg-orange-700 text-white flex items-center justify-center shadow-sm border-2 border-white transition-colors"
            title="Upload photo"
            aria-label="Upload employee photo"
          >
            <Camera className="w-3 h-3" />
          </button>
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-ink">Employee Photo</p>
          <p className="text-[11px] text-ink-muted mt-0.5">
            Upload a headshot (JPG, PNG, WebP) or paste an image URL.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={processing}
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-60 rounded-lg inline-flex items-center gap-1 transition-colors"
            >
              <Upload className="w-3 h-3" />
              {processing ? "Processing..." : value ? "Change Photo" : "Upload Photo"}
            </button>
            <button
              type="button"
              onClick={() => setShowUrlInput((s) => !s)}
              className="px-2.5 py-1 text-[11px] font-medium text-ink-muted bg-white border border-border-subtle hover:border-orange-300 hover:text-ink rounded-lg inline-flex items-center gap-1 transition-colors"
            >
              <Link2 className="w-3 h-3" />
              {showUrlInput ? "Hide URL" : "Paste URL"}
            </button>
            {value && (
              <button
                type="button"
                onClick={() => onChange("")}
                className="px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center gap-1 transition-colors"
                title="Remove photo"
              >
                <Trash2 className="w-3 h-3" />
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {showUrlInput && (
        <div>
          <input
            type="url"
            value={value.startsWith("data:") ? "" : value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="https://example.com/employee-photo.jpg"
            className={inputClass}
          />
        </div>
      )}
    </div>
  );
};

