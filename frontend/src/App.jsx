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

  const lookupPending = useRef(false);

  // Error handler
  const error = (err) =>
    err.response?.data?.message ||
    'Request failed. Check your connection.';

  // Send OTP
  async function sendOtp(e) {
    e.preventDefault();

    setBusy(true);
    setMessage('');

    try {
      const { data } = await api.post(
        '/auth/send-otp',
        { email: email.trim() }
      );

      setSent(true);
      setMessage(data.message);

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

  // Fetch product information
  const fetchProduct = useCallback(
    async (scannedCode) => {

      const value = scannedCode.trim();

      if (!value) {
        setMessage('Please enter or scan a product barcode.');
        return;
      }

      if (lookupPending.current) return;

      lookupPending.current = true;

      setBusy(true);
      setProduct(null);
      setMessage('');
      setCode(value);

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

        if (data.found === false) {
          setMessage(
            'Barcode decoded, but product details are unavailable.'
          );

        } else if (data.type === 'raw') {
          setMessage('Code decoded successfully.');

        } else {
          setMessage('Product details retrieved successfully.');
        }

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

  // Manual barcode search
  function lookup(e) {
    e.preventDefault();

    setScan(false);

    fetchProduct(code);
  }

  // QR and barcode scanner
  useEffect(() => {

    if (!scan || !token) return;

    let active = true;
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
        setMessage('Barcode captured. Fetching details...');

        await clearScanner();

        setScan(false);

        // Automatically fetch after scanning
        fetchProduct(decodedText);
      },

      () => {
        // Ignore continuous scan misses
      }
    );

    return () => {
      active = false;
      clearScanner();
    };

  }, [scan, token, fetchProduct]);

  // Open or close scanner
  function toggleScanner() {

    setProduct(null);

    if (!scan && !window.isSecureContext) {
      setMessage(
        'Live camera requires HTTPS. You can still scan an uploaded barcode image.'
      );
    } else {
      setMessage('');
    }

    setScan(previous => !previous);
  }

  // Reset session
  function endSession() {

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

  // Available product information
  const productFields = product
    ? {
        Barcode: product.barcode,
        Brand: product.brand,
        Manufacturer: product.manufacturer,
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

        Description: product.description,

        'Data source': product.source
      }
    : {};

  return (

    <main className="card">

      <span className="eyebrow">
        PRODUCT INFORMATION SYSTEM
      </span>

      <h1>Product Scanner</h1>

      <p className="subtitle">
        {token
          ? 'Scan any product barcode to view available information.'
          : 'Verify your email to access the product scanner.'}
      </p>

      {!token ? (

        <>

          {/* Email verification */}

          <form onSubmit={sendOtp}>

            <label htmlFor="email">
              Email address
            </label>

            <input
              id="email"
              type="email"
              required
              value={email}
              disabled={busy || sent}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
            />

            <small>
              Your email and verification time will be
              stored for product lookup access.
            </small>

            <button disabled={busy}>
              {busy
                ? 'Please wait...'
                : sent
                  ? 'Resend OTP'
                  : 'Send OTP'}
            </button>

          </form>

          {/* OTP verification */}

          {sent && (

            <form onSubmit={verifyOtp}>

              <label htmlFor="otp">
                Verification code
              </label>

              <input
                id="otp"
                type="text"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={otp}
                disabled={busy}
                onChange={e =>
                  setOtp(
                    e.target.value
                      .replace(/\D/g, '')
                      .slice(0, 6)
                  )
                }
                placeholder="Enter 6-digit OTP"
              />

              <button disabled={busy}>
                Verify OTP
              </button>

              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setSent(false);
                  setOtp('');
                  setMessage('');
                }}
              >
                Change email
              </button>

            </form>

          )}

        </>

      ) : (

        <>

          {/* Verified user */}

          <div className="verified">

            <strong>Email verified</strong>

            <span>{email}</span>

          </div>

          {/* Product search */}

          <form onSubmit={lookup}>

            <label htmlFor="code">
              Product barcode or QR data
            </label>

            <input
              id="code"
              type="text"
              required
              maxLength={2048}
              value={code}
              disabled={busy}
              onChange={e => {
                setCode(e.target.value);
                setProduct(null);
                setMessage('');
              }}
              placeholder="Enter product barcode"
            />

            <small>
              Enter the number printed below the barcode
              or scan the product directly.
            </small>

            <button disabled={busy}>
              {busy
                ? 'Fetching product...'
                : 'Find product'}
            </button>

            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={toggleScanner}
            >
              {scan
                ? 'Close scanner'
                : 'Scan QR / Barcode'}
            </button>

          </form>

          {/* Scanner */}

          {scan && (
            <div id="reader" />
          )}

          {/* Product details */}

          {product && (

            <section className="result">

              <div
                className={
                  product.found === true
                    ? 'result-status success'
                    : 'result-status neutral'
                }
              >
                {product.found === true
                  ? 'Product found'
                  : product.type === 'raw'
                    ? 'Code decoded'
                    : 'Product not found'}
              </div>

              {product.image && (

                <img
                  src={product.image}
                  alt={product.productName}
                  className="product-image"
                  referrerPolicy="no-referrer"
                  onError={e => {
                    e.currentTarget.style.display = 'none';
                  }}
                />

              )}

              <h2>{product.productName}</h2>

              <dl>

                {Object.entries(productFields)

                  .filter(([, value]) =>
                    value !== null &&
                    value !== undefined &&
                    value !== ''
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

                  <h3>Decoded information</h3>

                  <pre className="raw-data">

                    {product.decodedData !== null &&
                     product.decodedData !== undefined
                      ? JSON.stringify(
                          product.decodedData,
                          null,
                          2
                        )
                      : product.rawData}

                  </pre>

                </div>

              )}

              {product.type === 'barcode' && (

                <small className="disclaimer">
                  Batch number, manufacturing date and
                  expiry date may not be available in
                  standard product barcodes.
                  Database results do not confirm
                  product authenticity.
                </small>

              )}

              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setProduct(null);
                  setCode('');
                  setMessage('');
                  setScan(true);
                }}
              >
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
            End session
          </button>

        </>

      )}

      {busy && (

        <div className="loading" role="status">

          <span className="spinner" />

          Please wait...

        </div>

      )}

      {message && (

        <p role="status" className="message">
          {message}
        </p>

      )}

    </main>

  );
}