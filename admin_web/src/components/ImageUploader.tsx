import React, { useState } from 'react';
import axios from 'axios';
import { useAuth } from '../auth/AuthContext';
import { extractApiErrorMessage } from '../lib/apiClient';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

export interface UploadedImageAsset {
  publicId: string;
  url: string;
}

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return 'Only JPEG, PNG, and WebP images are allowed';
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return 'Image size must be 5 MB or less';
  }
  return null;
}

export function ImageUploader({
  folder,
  value,
  onChange,
  deferDelete = false
}: {
  folder: 'products' | 'categories';
  value: UploadedImageAsset | null;
  onChange: (asset: UploadedImageAsset | null) => void;
  deferDelete?: boolean;
}) {
  const { api } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const validationErr = validateImageFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const sigRes = await api.post<{
        data: {
          signature: string;
          timestamp: number;
          cloudName: string;
          apiKey: string;
          folder: string;
          publicId: string;
          assetLeafId: string;
        };
      }>('/admin/uploads/signature', {
        folder,
        mimeType: file.type,
        fileSizeBytes: file.size
      });
      const sig = sigRes.data.data;

      const form = new FormData();
      form.append('file', file);
      form.append('api_key', sig.apiKey);
      form.append('timestamp', String(sig.timestamp));
      form.append('signature', sig.signature);
      form.append('folder', sig.folder);
      form.append('public_id', sig.assetLeafId);
      form.append('allowed_formats', 'jpg,jpeg,png,webp');

      await axios.post(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, form);

      const verifyRes = await api.post<{ data: { publicId: string; url: string } }>(
        '/admin/uploads/verify',
        {
          publicId: sig.publicId,
          resourceType: folder === 'categories' ? 'Category' : 'Product'
        }
      );

      if (!deferDelete && value?.publicId && value.publicId !== verifyRes.data.data.publicId) {
        await api.delete('/admin/uploads', { data: { publicId: value.publicId } }).catch(() => {});
      }

      onChange({
        publicId: verifyRes.data.data.publicId,
        url: verifyRes.data.data.url
      });
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    if (!value) return;
    setError(null);
    if (deferDelete || !value.publicId) {
      onChange(null);
      return;
    }
    try {
      await api.delete('/admin/uploads', { data: { publicId: value.publicId } });
      onChange(null);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <label className="cursor-pointer rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
          {uploading ? 'Uploading...' : value ? 'Replace Image' : 'Upload Image'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            disabled={uploading}
            onChange={handleFileSelect}
          />
        </label>
        {value && (
          <button
            type="button"
            onClick={handleRemove}
            className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700"
          >
            Remove
          </button>
        )}
      </div>
      {value && (
        <img
          src={value.url}
          alt="Uploaded preview"
          className="h-16 w-16 rounded-lg object-cover border border-slate-200"
        />
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
