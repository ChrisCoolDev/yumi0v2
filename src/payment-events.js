// Pending payment callbacks (payment reference → callback function)
const paymentCallbacks = new Map();

function onPaymentConfirmed(paymentReference, callback) {
  paymentCallbacks.set(paymentReference, callback);
  // Auto-expire after 10 minutes
  setTimeout(() => paymentCallbacks.delete(paymentReference), 10 * 60 * 1000);
}

function consumePaymentCallback(paymentReference) {
  const callback = paymentCallbacks.get(paymentReference);
  if (callback) paymentCallbacks.delete(paymentReference);
  return callback || null;
}

module.exports = {
  consumePaymentCallback,
  onPaymentConfirmed,
};
