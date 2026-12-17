import {
  useState,
  useEffect,
  useCallback,
  useRef
} from 'react';

import axios from 'axios';

import {
  Html5QrcodeScanner,
  Html5QrcodeSupportedFormats,
  Html5QrcodeScanType
} from 'html5-qrcode';

import './App.css';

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

export default function App() {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState('');

  const [code, setCode] = useState('');
  const [scan, setScan] = useState(false);
  const [product, setProduct] = useState(null);

  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [batchLast4, setBatchLast4] = useState('');
  const [qrProductId, setQrProductId] = useState(() => {
    const id = new URLSearchParams(window.location.search).get('id') || '';
    return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : '';
  });
  const lookupPending = useRef(false);

  // Error handler
  const error = (err) =>
    err.response?.data?.message ||
    'Something went wrong. Please try again.';

  // Send OTP
  async function sendOtp(e) {
    e.preventDefault();

    setBusy(true);
    setMessage('');

    try {
      await api.post('/auth/send-otp', {
        email: email.trim()
      });

      setSent(true);
      setMessage('Verification code sent.');

    } catch (err) {
      setMessage(error(err));

    } finally {
      setBusy(false);
    }
  }

  // Verify OTP
  async function verifyOtp(e) {
    e.preventDefault();

    setBusy(true);
    setMessage('');

    try {
      const { data } = await api.post(
        '/auth/verify-otp',
        {
          email: email.trim(),
          otp
        }
      );

      setToken(data.token);
      setOtp('');
      setMessage('');

    } catch (err) {
      setMessage(error(err));

    } finally {
      setBusy(false);
    }
  }

  // Fetch product details
  const fetchProduct = useCallback(
    async (scannedCode) => {
      const value = scannedCode.trim();

      if (!value) {
        setMessage('Enter or scan a barcode.');
        return;
      }

      if (lookupPending.current) return;

      lookupPending.current = true;

      setBusy(true);
      setProduct(null);
      setMessage('');
      setCode(value);
      setBatchLast4('');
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
          setToken('');
          setSent(false);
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
    if (/^\d{4}$/.test(code.trim())) {
      setBatchLast4(code.trim());
      setMessage('Use Find manufacturing details below to search this batch.');
      return;
    }
    fetchProduct(code);
  }

  // Scope batch lookup to a product when available; otherwise search by suffix.
  const batchProductId = product?.productId || qrProductId;
  const batchBarcode = product?.type !== 'raw' ? (product?.barcode || '') : '';
  const canLookupBatch = Boolean(batchProductId || batchBarcode);

  async function lookupBatch(e) {
    e.preventDefault();
    if (lookupPending.current || !token) return;
    if (!/^\d{4}$/.test(batchLast4)) {
      setMessage('Enter the last 4 digits of your batch number.');
      return;
    }
    lookupPending.current = true;
    setScan(false);
    setBusy(true);
    setMessage('');
    try {
      const { data } = await api.post('/batch/verify', {
        last4: batchLast4,
        productId: batchProductId || '',
        barcode: batchBarcode
      }, { headers: { Authorization: `Bearer ${token}` } });
      setProduct(data);
      setQrProductId('');
    } catch (err) {
      if (err.response?.status === 401) endSession();
      setMessage(error(err));
    } finally {
      lookupPending.current = false;
      setBusy(false);
    }
  }

  // Camera and image scanner
  useEffect(() => {
    if (!scan || !token) return;

    let active = true;
    let disposed = false;
    let clearPromise = null;

    const scanner = new Html5QrcodeScanner(
      'reader',
      {
        fps: 10,

        qrbox: (width, height) => ({
          width: Math.floor(width * 0.85),
          height: Math.floor(height * 0.60)
        }),

        rememberLastUsedCamera: true,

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
        ],

        supportedScanTypes: window.isSecureContext
          ? [
              Html5QrcodeScanType.SCAN_TYPE_CAMERA,
              Html5QrcodeScanType.SCAN_TYPE_FILE
            ]
          : [
              Html5QrcodeScanType.SCAN_TYPE_FILE
            ]
      },
      false
    );

    function clearScanner() {
      if (!clearPromise) {
        clearPromise = scanner.clear().catch(() => {});
      }

      return clearPromise;
    }

    scanner.render(
      async (decodedText) => {
        if (!active) return;

        active = false;

        setCode(decodedText);
        setMessage('Barcode captured.');

        await clearScanner();

        if (disposed) return;

        setScan(false);

        // Automatically search after scanning
        fetchProduct(decodedText);
      },
      () => {}
    );

    return () => {
      active = false;
      disposed = true;
      clearScanner();
    };

  }, [scan, token, fetchProduct]);

  // Open or close scanner
  function toggleScanner() {
    setBatchLast4('');
    setQrProductId('');
    setProduct(null);

    if (!scan && !window.isSecureContext) {
      setMessage(
        'Camera requires HTTPS. You can upload a barcode image instead.'
      );
    } else {
      setMessage('');
    }

    setScan(previous => !previous);
  }

  // Scan another product
  function scanAnother() {
    setBatchLast4('');
    setQrProductId('');
    setProduct(null);
    setCode('');
    setMessage(
      window.isSecureContext
        ? ''
        : 'Upload a barcode image to continue.'
    );
    setScan(true);
  }

  // Sign out
  function endSession() {
    setBatchLast4('');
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
        Manufacturer: product.manufacturer,
        'Manufactured at': product.manufacturingLocation,
        'Factory address': product.factoryAddress,
        Category: product.category,
        Quantity: product.quantity,
        Model: product.model,
        Color: product.color,
        Weight: product.weight,
        Country: product.country,
        Ingredients: product.ingredients,

        'Nutrition grade':
          product.nutritionGrade?.toUpperCase(),

        'Batch number': product.batchNumber,

        'Manufacturing date':
          formatDate(product.manufacturingDate),

        'Expiry date':
          formatDate(product.expiryDate),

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
    <div className="app">

      {/* Header */}
      <header className="topbar">

        <div className="brand">
          <div className="brand-icon">
            <Icon name="scan" size={22} />
          </div>

          <span>Product Scanner</span>
        </div>

        <div className="secure-icon">
          <Icon name="lock" size={18} />
        </div>

      </header>

      <main className="card">

        {/* Page heading */}
        <div className="hero">

          <div className="hero-icon">
            <Icon
              name={
                token
                  ? 'scan'
                  : sent
                    ? 'mail'
                    : 'scan'
              }
              size={46}
            />
          </div>

          <h1>
            {token
              ? 'Scan a product'
              : sent
                ? 'Check your email'
                : 'Scan. Discover.'}
          </h1>

          <p className="subtitle">
            {token
              ? 'Scan a barcode or search by batch number.'
              : sent
                ? 'Enter your 6-digit verification code.'
                : 'Discover product details in seconds.'}
          </p>

        </div>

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

              <small className="privacy">
                Your email and verification time
                are stored.
              </small>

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

            <div className="verified">
              <Icon name="check" size={17} />
              Email verified
            </div>

            <button
              type="button"
              className="primary scan-button"
              disabled={busy}
              onClick={toggleScanner}
            >
              <Icon
                name={scan ? 'close' : 'camera'}
                size={21}
              />

              {scan
                ? 'Close scanner'
                : 'Scan barcode / QR'}
            </button>

            {scan && <div id="reader" />}

            <div className="separator">
              <span>or enter manually</span>
            </div>

            <form onSubmit={lookup}>

              <label htmlFor="code">
                Barcode or QR code
              </label>

              <div className="input-group">

                <Icon name="scan" size={20} />

                <input
                  id="code"
                  type="text"
                  required
                  maxLength={2048}
                  value={code}
                  disabled={busy}
                  placeholder="Enter barcode or QR code"
                  onChange={e => {
                    setCode(e.target.value);
                    setBatchLast4('');
                    setQrProductId('');
                    setProduct(null);
                    setMessage('');
                  }}
                />

              </div>

              <button
                className="secondary"
                disabled={busy}
              >
                <Icon name="search" size={18} />

                {busy
                  ? 'Searching...'
                  : 'Find product'}
              </button>

            </form>

            {(
              <>
                <div className="separator"><span>Manufacturing details</span></div>
                <section className="batch-section">
                  <div className="batch-heading">
                    <div className="batch-icon"><Icon name="search" size={22} /></div>
                    <div>
                      <h3>Batch lookup</h3>
                      <p>Enter the last 4 digits of your batch number.</p>
                      <p className="batch-context">{canLookupBatch ? `Product: ${product?.productName || batchProductId || batchBarcode}` : 'You can search by batch number directly.'}</p>
                    </div>
                  </div>
                  <form onSubmit={lookupBatch}>
                    <label htmlFor="batchLast4">Batch number</label>
                    <input id="batchLast4" className="batch-input" type="text"
                      inputMode="numeric" autoComplete="off" pattern="[0-9]{4}"
                      maxLength={4} placeholder="0000" value={batchLast4}
                      disabled={busy} required onChange={e => {
                        setBatchLast4(e.target.value.replace(/\D/g, '').slice(0, 4));
                        setMessage('');
                      }} />
                    <button type="submit" className="secondary"
                      disabled={busy || batchLast4.length !== 4}>
                      Find manufacturing details
                    </button>
                  </form>
                </section>
              </>
            )}

            {/* Product result */}
            {product && (

              <section className="result">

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
                    Try scanning another product.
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
                  className="secondary"
                  disabled={busy}
                  onClick={scanAnother}
                >
                  <Icon name="scan" size={19} />
                  Scan another product
                </button>

              </section>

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

        {/* Loading */}
        {busy && (
          <div className="loading" role="status">
            <span className="spinner" />
            Please wait...
          </div>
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
        <Icon name="lock" size={13} />
        Secure email verification
      </footer>

    </div>
  );
}