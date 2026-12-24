import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { submitStudentQrAttendance } from '../../lib/studentApi';
import Button from '../../shared/Button';
import Icon from '../../shared/icons';
import useDialogA11y from '../../shared/useDialogA11y';

const DEVICE_STORAGE_KEY = 'edu_erp_qr_device_id';

function getOrCreateDeviceId() {
  try {
    const existing = window.localStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof window.crypto?.randomUUID === 'function'
        ? window.crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(DEVICE_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export default function QrCheckInModal({ open, onClose, onSuccess }) {
  const [token, setToken] = useState('');
  const [gps, setGps] = useState({ status: 'idle', lat: null, lng: null, accuracy: null, error: '' });
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const busyRef = useRef(false);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraOn(false);
  }, []);

  const closeModal = useCallback(() => {
    stopCamera();
    onClose();
  }, [stopCamera, onClose]);

  useDialogA11y({
    open,
    onClose: closeModal,
    containerRef: dialogRef,
    initialFocusRef: closeRef,
  });

  const requestGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGps({ status: 'error', lat: null, lng: null, accuracy: null, error: 'GPS geolocation unavailable in this browser.' });
      return;
    }
    setGps((s) => ({ ...s, status: 'loading', error: '' }));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({
          status: 'ready',
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0),
          error: '',
        });
      },
      (err) => {
        setGps({
          status: 'error',
          lat: null,
          lng: null,
          accuracy: null,
          error: err.message || 'Allow location access on your phone/browser so campus proximity can be verified.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, []);

  const submitCode = useCallback(
    async (rawCode) => {
      const cleaned = String(rawCode || '').trim();
      if (!cleaned || busyRef.current) return;
      busyRef.current = true;
      setSubmitting(true);
      setError('');
      try {
        const res = await submitStudentQrAttendance({
          token: cleaned,
          latitude: gps.lat,
          longitude: gps.lng,
          accuracy: gps.accuracy,
          deviceId: getOrCreateDeviceId(),
        });
        stopCamera();
        setResult(res);
        if (onSuccess) onSuccess(res);
      } catch (err) {
        setError(err.message || 'Unable to verify QR attendance.');
      } finally {
        busyRef.current = false;
        setSubmitting(false);
      }
    },
    [gps.lat, gps.lng, gps.accuracy, onSuccess, stopCamera]
  );

  useEffect(() => {
    if (!open) {
      Promise.resolve().then(() => stopCamera());
      return undefined;
    }
    Promise.resolve().then(() => {
      setToken('');
      setResult(null);
      setError('');
      setCameraError('');
      requestGps();
    });
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
    };
  }, [open, requestGps, stopCamera]);

  const startCamera = async () => {
    setCameraError('');
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Paste the live code below instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });

      const tick = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && !busyRef.current) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: 'dontInvert',
            });
            if (decoded?.data) {
              setToken(decoded.data);
              submitCode(decoded.data);
              return;
            }
          }
        }
        if (streamRef.current) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      setCameraError(err.message || 'Camera permission denied. Enter the live classroom code below.');
      stopCamera();
    }
  };

  if (!open) return null;

  return (
    <div
      className="att-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-checkin-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) closeModal();
      }}
    >
      <div className="att-modal" ref={dialogRef} tabIndex={-1}>
        <div className="att-modal__head">
          <div>
            <h2 className="erp-card-title" id="qr-checkin-title">
              Mark QR Attendance
            </h2>
            <p className="att-modal__sub">
              Uses live rotating QR + mobile GPS latitude/longitude (no college Wi-Fi needed).
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="erp-icon-btn"
            onClick={closeModal}
            aria-label="Close QR attendance modal"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        {/* GPS Location Status */}
        <div className={`att-gps-status is-${gps.status}`}>
          <div className="att-gps-status__info">
            <Icon name="mapPin" size={16} />
            <div>
              {gps.status === 'ready' && (
                <>
                  <strong>GPS ready</strong>
                  <span className="tabular-nums">
                    {gps.lat}, {gps.lng} (±{gps.accuracy}m)
                  </span>
                </>
              )}
              {gps.status === 'loading' && <strong>Detecting mobile GPS location…</strong>}
              {gps.status === 'error' && (
                <>
                  <strong>GPS unavailable</strong>
                  <span>{gps.error}</span>
                </>
              )}
            </div>
          </div>
          <button type="button" className="erp-btn erp-btn--secondary" onClick={requestGps}>
            Refresh GPS
          </button>
        </div>

        {result ? (
          <div className="att-qr-success" role="status">
            <div className="att-qr-success__head">
              <span className="att-qr-success__icon" aria-hidden="true">
                <Icon name="checkCircle" size={24} />
              </span>
              <div>
                <span className="att-qr-success__pill">Marked Present</span>
                <strong className="att-qr-success__title">
                  {result.alreadyMarked ? 'Attendance already recorded' : 'Your attendance is done!'}
                </strong>
              </div>
            </div>
            <div className="att-qr-success__meta">
              <p>
                <strong>{result.subjectCode}</strong> · {result.subjectName}
              </p>
              <p className="tabular-nums">
                Date: {result.sessionDate}
                {result.distanceMeters != null ? ` · ${Math.round(result.distanceMeters)}m from class` : ''}
              </p>
              <p className="att-qr-success__sync">
                Synced across your Day, Week, Month, and Dashboard views.
              </p>
            </div>
            <button
              type="button"
              className="erp-btn erp-btn--primary att-qr-success__done"
              onClick={closeModal}
            >
              Done
            </button>
          </div>
        ) : (
          <div className="att-qr-body">
            {/* Camera Scanner */}
            <div className="att-qr-cam-wrap">
              {cameraOn ? (
                <div className="att-qr-video-box">
                  <video ref={videoRef} playsInline muted className="att-qr-video" />
                  <button type="button" className="erp-btn erp-btn--secondary" onClick={stopCamera}>
                    Stop Camera
                  </button>
                </div>
              ) : (
                <button type="button" className="erp-btn erp-btn--secondary" onClick={startCamera}>
                  <Icon name="camera" size={16} />
                  <span>Open Camera to Scan QR</span>
                </button>
              )}
              <canvas ref={canvasRef} hidden />
              {cameraError && <p className="att-qr-err">{cameraError}</p>}
            </div>

            {/* Rotating Code Fallback */}
            <form
              className="att-qr-form"
              onSubmit={(e) => {
                e.preventDefault();
                submitCode(token);
              }}
            >
              <label className="att-qr-field">
                <span>Or enter live rotating code</span>
                <input
                  type="text"
                  className="att-qr-input"
                  placeholder="EDUQR1...."
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  required
                />
              </label>

              {error && (
                <p className="att-qr-err" role="alert">
                  {error}
                </p>
              )}

              <div className="att-qr-actions">
                <button type="button" className="erp-btn erp-btn--ghost" onClick={closeModal}>
                  Cancel
                </button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  loadingLabel="Saving..."
                  disabled={!token.trim()}
                >
                  <Icon name="qr" size={16} />
                  <span>Mark Present</span>
                </Button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
