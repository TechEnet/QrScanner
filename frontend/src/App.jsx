import {
  useState,
  useEffect,
  useCallback,
  useRef
} from 'react';

import axios from 'axios';

import {
  Html5Qrcode,
  Html5QrcodeSupportedFormats
} from 'html5-qrcode';

import './App.css';
import toast, { Toaster } from 'react-hot-toast';

// API configuration
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 30000
});

// Icons - No additional library required
function Icon({ name, size = 24 }) {
  const paths = {
    scan: (
      <>
        <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" />
        <path d="M8 8v8M11 8v8M14 8v8M17 8v8" />
      </>
    ),

    mail: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="m3 7 9 6 9-6" />
      </>
    ),

    arrow: (
      <>
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </>
    ),

    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="3" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        <path d="M12 14v3" />
      </>
    ),

    check: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),

    camera: (
      <>
        <path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
        <circle cx="12" cy="13" r="4" />
      </>
    ),

    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 5 5" />
      </>
    ),

    close: (
      <path d="m6 6 12 12M18 6 6 18" />
    ),

    logout: (
      <>
        <path d="M10 4H5v16h5M10 12h11" />
        <path d="m17 8 4 4-4 4" />
      </>
    )
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

// Illustrative EAN-style barcode; deliberately not a real product code.
function BarcodeGuide({ scan, busy, onClick }) {
  const widths = [2,1,3,2,1,4,2,1,2,3,1,2,4,1,2,3,2,1,4,2,1,3,2,1,2,4,1,3,2,1,2];
  let x = 22;
  return (
    <button type="button" className="barcode-guide barcode-trigger"
      onClick={onClick} disabled={busy} aria-expanded={scan}>
      <span className="barcode-frame" aria-hidden="true">
        <svg className="barcode-art" viewBox="0 0 210 88" fill="none">
          {widths.map((width, i) => {
            const left = x;
            x += width + (i % 3 === 0 ? 4 : 3);
            return <rect key={i} x={left} y="8" width={width} height={i % 7 === 0 ? 58 : 51} fill="#191919" />;
          })}
          <text x="105" y="81" textAnchor="middle" fontSize="11" letterSpacing="3" fill="#525252">0 123456 78901 X</text>
        </svg>
        <span className="scan-corner tl" /><span className="scan-corner tr" />
        <span className="scan-corner bl" /><span className="scan-corner br" />
        <span className="guide-line" />
      </span>
      <span className="barcode-action"><Icon name={scan ? 'close' : 'camera'} size={19} />{scan ? 'Close scanner' : 'Tap to scan'}</span>
    </button>
  );
}

const SESSION_KEY = 'epantry_scanner_session';

function sessionExpiry(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload));
    return Number.isFinite(exp) ? exp * 1000 : 0;
  } catch { return 0; }
}

function saveSession(token) {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* Storage unavailable: session remains in memory. */ }
}

function readSession() {
  try {
    const token = localStorage.getItem(SESSION_KEY) || '';
    if (sessionExpiry(token) > Date.now()) return token;
    saveSession('');
  } catch { /* Storage unavailable. */ }
  return '';
}

export default function App() {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState(readSession);

  const [code, setCode] = useState('');
  const [scan, setScan] = useState(false);
  const [cameraFacing, setCameraFacing] = useState('environment');
  const [cameraStatus, setCameraStatus] = useState('');
  const cameraQueue = useRef(Promise.resolve());
  const [product, setProduct] = useState(null);
  const [lookupType, setLookupType] = useState('barcode');
  const [facility, setFacility] = useState(null);

  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [batchFirst3, setBatchFirst3] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const batchRefs = useRef([]);
  const [qrProductId, setQrProductId] = useState(() => {
    const id = new URLSearchParams(window.location.search).get('id') || '';
    return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : '';
  });
  const lookupPending = useRef(false);
  const [resultView, setResultView] = useState(false);
  const resultAnchor = useRef(null);

  useEffect(() => {
    if (!token) setResultView(false);
  }, [token]);

  useEffect(() => {
    if (!token || !resultView || !window.matchMedia('(max-width: 759px)').matches) return;
    const frame = window.requestAnimationFrame(() => {
      resultAnchor.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [token, resultView, busy]);

  // Clear expired sessions and synchronize sign-out across tabs.
  useEffect(() => {
    function syncSession(event) {
      if (event.key === SESSION_KEY || event.key === null) {
        setToken(readSession());
        setScan(false);
        setProduct(null);
        setSent(false);
        setOtp('');
      }
    }
    window.addEventListener('storage', syncSession);
    return () => window.removeEventListener('storage', syncSession);
  }, []);

  useEffect(() => {
    if (!token) return;
    const checkExpiry = () => {
      if (sessionExpiry(token) <= Date.now()) {
        saveSession('');
        setToken('');
        setScan(false);
        setProduct(null);
        setSent(false);
        setOtp('');
        toast.error('Session expired. Please verify your email again.');
      }
    };
    checkExpiry();
    const timer = window.setInterval(checkExpiry, 15000);
    window.addEventListener('focus', checkExpiry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkExpiry);
    };
  }, [token]);

  // Error handler
  const error = (err) =>
    err.response?.data?.message ||
    'Something went wrong. Please try again.';

  // Send OTP (also used for resend)
  async function sendOtp(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    const toastId = toast.loading('Sending verification code...');
    try {
      await api.post('/auth/send-otp', { email: email.trim() });
      setSent(true);
      setOtp('');
      toast.success('OTP sent successfully! Check your email.', { id: toastId });
    } catch (err) {
      toast.error(error(err), { id: toastId });
    } finally {
      setBusy(false);
    }
  }

  // Verify OTP
  async function verifyOtp(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    const toastId = toast.loading('Verifying your email...');
    try {
      const { data } = await api.post('/auth/verify-otp', {
        email: email.trim(), otp
      });
      if (typeof data?.token !== 'string' || !data.token.trim()) {
        toast.error('Verification did not return a session. Please try again.', { id: toastId });
        return;
      }
      saveSession(data.token);
      setToken(data.token);
      setOtp('');
      toast.success('Email verified successfully!', { id: toastId });
    } catch (err) {
      toast.error(error(err), { id: toastId });
    } finally {
      setBusy(false);
    }
  }

  // Fetch product details
  const fetchProduct = useCallback(
    async (scannedCode) => {
      const value = scannedCode.trim();

      if (!/^(?:\d{8}|\d{12,14})$/.test(value)) {
        setMessage('Enter or scan a valid GTIN, EAN or UPC.');
        return;
      }

      if (lookupPending.current) return;

      lookupPending.current = true;

      setLookupType('barcode');
      setResultView(true);
      setBusy(true);
      setProduct(null);
      setMessage('');
      setCode(value);
      setBatchFirst3('');
    setFacility(null);
      setQrProductId('');

      try {
        const { data } = await api.post(
          '/product/verify',
          { code: value },
          {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }
        );

        setProduct(data);

      } catch (err) {
        if (err.response?.status === 401) {
          setScan(false);
          saveSession('');
          setToken('');
          setSent(false);
        } else {
          setProduct({ found: false, barcode: value });
        }

        setMessage(error(err));

      } finally {
        lookupPending.current = false;
        setBusy(false);
      }
    },
    [token]
  );

  // Manual search
  function lookup(e) {
    e.preventDefault();

    setScan(false);
    fetchProduct(code);
  }

  const batchBarcode = product ? String(product.barcode || '') : '';
  const canLookupBatch = /^\d{8}$|^\d{12,14}$/.test(batchBarcode);

  async function lookupBatch(e) {
    e.preventDefault();
    if (lookupPending.current || !token) return;
    if (!canLookupBatch || !/^\d{3}$/.test(batchFirst3)) {
      setMessage('Identify a product and enter the first 3 digits.');
      return;
    }
    lookupPending.current = true;
    setScan(false);
    setLookupType('batch');
    setResultView(true);
    setBusy(true);
    setFacility(null);
    setMessage('');
    try {
      const { data } = await api.post('/batch/verify', {
        first3: batchFirst3,
        barcode: batchBarcode
      }, { headers: { Authorization: `Bearer ${token}` } });
      setFacility(data);
      setQrProductId('');
    } catch (err) {
      if (err.response?.status === 401) endSession();
      setMessage(error(err));
    } finally {
      lookupPending.current = false;
      setBusy(false);
    }
  }

  // Custom camera UI: rear/front only, with serialized camera cleanup.
  useEffect(() => {
    if (!scan || !token) return;
    let cancelled = false;
    let captured = false;
    let scanner = null;
    let started = false;
    let stopPromise = null;
    setCameraStatus('Opening camera...');

    function stopCamera() {
      if (!stopPromise) stopPromise = (async () => {
        if (!scanner) return;
        if (started) {
          await scanner.stop();
          started = false;
        }
        scanner.clear();
      })();
      return stopPromise;
    }

    const startTask = cameraQueue.current.catch(() => {}).then(async () => {
      if (cancelled) return;
      try {
        scanner = new Html5Qrcode('reader', {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.ITF,
            Html5QrcodeSupportedFormats.DATA_MATRIX,
            Html5QrcodeSupportedFormats.PDF_417
          ], verbose: false
        });
        await scanner.start({ facingMode: { exact: cameraFacing } }, {
          fps: 10,
          qrbox: (width, height) => ({ width: Math.floor(width * 0.85), height: Math.floor(height * 0.60) })
        }, (decodedText) => {
          if (cancelled || captured) return;
          captured = true;
          setCode(decodedText);
          setScan(false);
          fetchProduct(decodedText);
        }, () => {});
        started = true;
        if (!cancelled) setCameraStatus('');
      } catch (err) {
        if (!cancelled) setCameraStatus('Camera unavailable. Check permission or try the other camera.');
      }
    });
    cameraQueue.current = startTask;
    return () => {
      cancelled = true;
      cameraQueue.current = startTask.then(stopCamera).catch(() => {});
    };
  }, [scan, token, cameraFacing, fetchProduct]);

  // Open or close scanner
  function toggleScanner() {
    setResultView(false);
    setBatchFirst3('');
    setFacility(null);
    setQrProductId('');
    setProduct(null);

    if (!scan && !window.isSecureContext) {
      setMessage(
        'Camera requires HTTPS. Enter the barcode manually instead.'
      );
    } else {
      setMessage('');
    }

    setScan(previous => !previous);
  }

  // Scan another product
  function scanAnother() {
    setResultView(false);
    setBatchFirst3('');
    setFacility(null);
    setQrProductId('');
    setProduct(null);
    setCode('');
    setMessage(
      window.isSecureContext
        ? ''
        : 'Camera requires HTTPS. Enter the barcode manually instead.'
    );
    setScan(true);
  }

  // Sign out
  function endSession() {
    setResultView(false);
    saveSession('');
    setBatchFirst3('');
    setFacility(null);
    setQrProductId('');
    setScan(false);
    setToken('');
    setSent(false);
    setEmail('');
    setOtp('');
    setCode('');
    setProduct(null);
    setMessage('');
  }

  // Format dates
  function formatDate(value) {
    if (!value) return '';

    const parsedDate = new Date(value);

    if (Number.isNaN(parsedDate.getTime())) {
      return '';
    }

    return parsedDate.toLocaleDateString(
      'en-IN',
      { timeZone: 'UTC' }
    );
  }

  // Available product fields
  const productFields = product
    ? {
        Barcode: product.barcode,
        Brand: product.brand,
        Category: product.category,
        Quantity: product.quantity,
        Model: product.model,
        Color: product.color,
        Weight: product.weight,
        'Markets sold in': product.country,
        Ingredients: product.ingredients,

        'Nutrition grade':
          typeof product.nutritionGrade === 'string' ? product.nutritionGrade.toUpperCase() : undefined,




        Description: product.description
      }
    : {};

  const isRaw = product?.type === 'raw';

  const productFound =
    product?.found === true ||
    (
      product?.found === undefined &&
      ['Open Food Facts', 'UPCitemdb'].includes(
        product?.source
      )
    );

  return (
    <div className={`app${token ? ' scanner-app' : ' auth-app'}${token && resultView ? ' result-view' : ''}`}>
      <Toaster
        position="top-center"
        reverseOrder={false}
        gutter={10}
        containerStyle={{ top: 'max(16px, env(safe-area-inset-top))', left: 16, right: 16 }}
        toastOptions={{
          duration: 3500,
          style: {
            background: '#FFFFFF', color: '#191919',
            padding: '14px 16px', border: '1px solid #E8E5E2',
            borderRadius: '14px', fontSize: '13px', fontWeight: 550,
            lineHeight: 1.6, maxWidth: '380px',
            boxShadow: '0 8px 30px rgba(0,0,0,0.08)'
          },
          success: { iconTheme: { primary: '#16803D', secondary: '#FFFFFF' } },
          error: { duration: 4500, iconTheme: { primary: '#DC2626', secondary: '#FFFFFF' } },
          loading: { iconTheme: { primary: '#F26522', secondary: '#FFF1E8' } }
        }}
      />

      {/* Header */}
      <header className="topbar">

        <div className="brand">
          <div className="brand-icon">
            <Icon name="scan" size={22} />
          </div>

          <span>Product Scanner</span>
        </div>

        {token && <div className="secure-icon">
          <Icon name="lock" size={18} />
        </div>}

      </header>

      <main className="card" ref={resultAnchor} tabIndex={token ? -1 : undefined}>

        {/* Authentication heading */}
        {!token && (
          <div className="hero">
            <h1>{sent ? 'Check your email' : 'Welcome'}</h1>
            <p className="subtitle">
              {sent
                ? 'Enter your 6-digit verification code.'
                : 'Enter your email to get started.'}
            </p>
          </div>
        )}

        {!token ? (

          !sent ? (

            /* Email screen */
            <form onSubmit={sendOtp}>

              <label htmlFor="email">
                Email address
              </label>

              <div className="input-group">

                <Icon name="mail" size={19} />

                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  disabled={busy}
                  onChange={e =>
                    setEmail(e.target.value)
                  }
                  placeholder="Enter your email"
                />

              </div>

              <button
                className="primary"
                disabled={busy}
              >
                {busy ? 'Sending...' : 'Continue'}

                {!busy && (
                  <Icon name="arrow" size={19} />
                )}
              </button>

              {/* <small className="privacy">
                <Icon name="lock" size={14} />
                Secure email verification
                <span className="privacy-note">Your email and verification time are stored.</span>
              </small> */}

            </form>

          ) : (

            /* OTP screen */
            <>

              <div className="email-preview">
                {email}
              </div>

              <form onSubmit={verifyOtp}>

                <label htmlFor="otp">
                  Verification code
                </label>

                <input
                  id="otp"
                  className="otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  value={otp}
                  disabled={busy}
                  required
                  onChange={e =>
                    setOtp(
                      e.target.value
                        .replace(/\D/g, '')
                        .slice(0, 6)
                    )
                  }
                />

                <button
                  className="primary"
                  disabled={busy}
                >
                  {busy
                    ? 'Verifying...'
                    : 'Verify email'}

                  {!busy && (
                    <Icon name="arrow" size={19} />
                  )}
                </button>

              </form>

              <div className="auth-actions">

                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={sendOtp}
                >
                  Resend code
                </button>

                <span className="action-divider" />

                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    setSent(false);
                    setOtp('');
                    setMessage('');
                  }}
                >
                  Change email
                </button>

              </div>

            </>

          )

        ) : (

          /* Product scanner screen */
          <>
            <div className="scanner-options">
            <section className="barcode-option" aria-labelledby="barcode-title">
              <BarcodeGuide scan={scan} busy={busy} onClick={toggleScanner} />
              <div className="option-heading"><h2 id="barcode-title">STEP 1 – Identify the Product</h2></div>

            {scan && (
              <>
                <p className="scan-hint">Keep the code inside the frame.</p>
                <div id="reader" />
                <div className="camera-switch" role="group" aria-label="Choose camera">
                  <button type="button" aria-pressed={cameraFacing === 'environment'} onClick={() => setCameraFacing('environment')}>Back camera</button>
                  <button type="button" aria-pressed={cameraFacing === 'user'} onClick={() => setCameraFacing('user')}>Front camera</button>
                </div>
                {cameraStatus && <p className="scan-hint" role="status">{cameraStatus}</p>}
              </>
            )}

            <button type="button" className="manual-toggle" aria-expanded={manualOpen} aria-controls="manual-code-form" onClick={() => setManualOpen(v => !v)}>
              Enter barcode manually <span aria-hidden="true">{manualOpen ? '−' : '+'}</span>
            </button>

            {manualOpen && (
            <form onSubmit={lookup} className="manual-search" id="manual-code-form">

              <label htmlFor="code">
                GTIN / EAN / UPC
              </label>

              <div className="manual-search-row">
              <div className="input-group">

                <Icon name="scan" size={20} />

                <input
                  id="code"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={14}
                  value={code}
                  disabled={busy}
                  placeholder="Enter barcode"
                  onChange={e => {
                    setCode(e.target.value);
                    setBatchFirst3('');
    setFacility(null);
                    setQrProductId('');
                    setProduct(null);
                    setMessage('');
                  }}
                />

              </div>

              <button type="submit" className="secondary manual-search-button"
                disabled={busy || !code.trim()} aria-label="Find product" title="Find product">
                <Icon name="search" size={22} />
              </button>
              </div>

            </form>

            )}
            </section>

            </div>

            {/* Product result */}
            {product && (

              <section className="result">
                <h2 className="identified-step-title">STEP 1 – Identify the Product</h2>

                <div
                  className={`result-status ${
                    productFound
                      ? 'success'
                      : 'neutral'
                  }`}
                >
                  {productFound
                    ? 'Product found'
                    : isRaw
                      ? 'Code scanned'
                      : 'Product not found'}
                </div>

                {product.image && (
                  <img
                    key={product.image}
                    src={product.image}
                    alt={product.productName}
                    className="product-image"
                    referrerPolicy="no-referrer"
                    onError={e => {
                      e.currentTarget.style.display =
                        'none';
                    }}
                  />
                )}

                {product.isDemo && <small className="demo-label">Demo product</small>}
                {product.dataVerified === false && (
                  <small className="demo-label">Information encoded in QR; not independently verified.</small>
                )}
                <h2>
                  {!productFound && !isRaw
                    ? 'Details unavailable'
                    : product.productName}
                </h2>

                {!productFound && !isRaw && (
                  <p className="result-description">
                    Product details are unavailable. You can still check the manufacturing facility below.
                  </p>
                )}

                <dl>
                  {Object.entries(productFields)
                    .filter(([key, value]) =>
                      value !== null &&
                      value !== undefined &&
                      value !== '' &&
                      !(
                        !productFound &&
                        !isRaw &&
                        key === 'Description'
                      )
                    )
                    .map(([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{String(value)}</dd>
                      </div>
                    ))}
                </dl>

                {product.rawData && (
                  <div className="raw-section">

                    <h3>Scanned information</h3>

                    <pre className="raw-data">
                      {product.decodedData != null
                        ? JSON.stringify(
                            product.decodedData,
                            null,
                            2
                          )
                        : product.rawData}
                    </pre>

                  </div>
                )}

                <button
                  type="button"
                  className="secondary scan-another-product"
                  disabled={busy}
                  onClick={scanAnother}
                >
                  <Icon name="scan" size={19} />
                  Scan another product
                </button>

                {canLookupBatch && (<>
            <section className="batch-section" aria-labelledby="batch-title">
              <div className="batch-heading">
                <div className="option-heading">
                  <h2 id="batch-title">STEP 2 – Locate the Facility</h2>
                  
                </div>
              </div>
              <form onSubmit={lookupBatch}>
                <div className="batch-label" id="batch-label">Enter first 3 digits of the batch number</div>
                <div className="batch-digits" role="group" aria-labelledby="batch-label" onPaste={e => {
                  const digits = e.clipboardData.getData('text').trim().slice(0, 3);
                  if (!/^\d{1,3}$/.test(digits)) return;
                  e.preventDefault(); setBatchFirst3(digits); setMessage(''); setFacility(null);
                  batchRefs.current[Math.min(digits.length, 2)]?.focus();
                }}>
                  {[0, 1, 2].map(i => (
                    <input key={i} ref={el => { batchRefs.current[i] = el; }}
                      aria-label={`Batch digit ${i + 1}`} type="text" inputMode="numeric"
                      autoComplete="off" maxLength={1} placeholder="0" disabled={busy}
                      value={batchFirst3[i] || ''}
                      onFocus={e => e.target.select()}
                      onChange={e => {
                        const digit = e.target.value.replace(/\D/g, '').slice(-1);
                        if (i > batchFirst3.length) { batchRefs.current[batchFirst3.length]?.focus(); return; }
                        setBatchFirst3(digit ? batchFirst3.slice(0, i) + digit + batchFirst3.slice(i + 1) : batchFirst3.slice(0, i));
                        setMessage(''); setFacility(null);
                        if (digit && i < 2) batchRefs.current[i + 1]?.focus();
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Backspace' && !batchFirst3[i] && i > 0) {
                          e.preventDefault(); setFacility(null); setBatchFirst3(batchFirst3.slice(0, i - 1)); batchRefs.current[i - 1]?.focus();
                        }
                        if (e.key === 'ArrowLeft' && i > 0) batchRefs.current[i - 1]?.focus();
                        if (e.key === 'ArrowRight' && i < 2) batchRefs.current[i + 1]?.focus();
                      }} />
                  ))}
                </div>
                {/^[0-9]{3}$/.test(batchFirst3) && (
                  <button type="submit" className="batch-submit" disabled={busy}>
                    View facility details <Icon name="arrow" size={18} />
                  </button>
                )}
              </form>
            </section>

                {facility && <section className="facility-result" aria-live="polite">
                  <h2>Facility found</h2>
                  <dl><div><dt>Manufactured by</dt><dd>{facility.manufacturer}</dd></div>
                  <div><dt>FSSAI license number</dt><dd>{facility.fssaiLicenseNumber}</dd></div>
                  <div><dt>Unit address</dt><dd>{facility.factoryAddress}</dd></div></dl>
                  {facility.isDemo && <small className="demo-label">Demo facility — not a real license</small>}
                </section>}
                </>)}


              </section>

            )}

        {/* Loading */}
        {busy && token && (
          <div className="loading" role="status">
            <span className="spinner" />
            Please wait...
          </div>
        )}

            <button
              type="button"
              className="end-session"
              disabled={busy}
              onClick={endSession}
            >
              <Icon name="logout" size={17} />
              Sign out
            </button>

          </>

        )}

        {/* Status messages */}
        {message && (
          <p className="message" role="status">
            {message}
          </p>
        )}

      </main>

      {/* Footer */}
      <footer className="footer">
        <span>© {new Date().getFullYear()} <strong>ENETSTUDIOZ</strong>. All rights reserved.</span>
      </footer>

    </div>
  );
}