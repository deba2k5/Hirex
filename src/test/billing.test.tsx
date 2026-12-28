import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UpgradeDialog from '@/components/billing/UpgradeDialog';
import { mockApi } from './api';

const plans = {
  enabled: true, live: false, enforce: false, currency: 'INR', perks: ['Unlimited retakes'], enterprise: [], enterprisePerks: [],
  plans: [{ id: 'pro_month', name: 'Pro · 1 month', amount: 19900, days: 30, blurb: 'A month', best: false }],
};
const order = { keyId: 'rzp_test', orderId: 'order_1', amount: 19900, currency: 'INR', planName: 'Pro · 1 month', prefill: { name: 'A', email: 'a@x.test' } };

/** Razorpay Checkout stand-in: `outcome` decides what the "customer" does. */
function fakeRazorpay(outcome: 'pay' | 'dismiss' | 'fail') {
  window.Razorpay = class {
    opts: Record<string, any>;
    failed?: (r: { error?: { description?: string } }) => void;
    constructor(opts: Record<string, any>) { this.opts = opts; }
    on(_event: string, cb: (r: { error?: { description?: string } }) => void) { this.failed = cb; }
    open() {
      if (outcome === 'pay') void this.opts.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
      if (outcome === 'dismiss') this.opts.modal.ondismiss();
      if (outcome === 'fail') { this.failed?.({ error: { description: 'Card declined' } }); this.opts.modal.ondismiss(); }
    }
  } as unknown as typeof window.Razorpay;
}

describe('Hirex Pro checkout', () => {
  it('confirms Pro after the server verifies the payment', async () => {
    fakeRazorpay('pay');
    const until = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const api = mockApi({
      'GET /api/billing/plans': () => plans,
      'POST /api/billing/orders': () => order,
      'POST /api/billing/verify': () => ({ ok: true, pro: { active: true, until, plan: 'pro_month' } }),
    });
    const onUpgraded = vi.fn();
    render(<UpgradeDialog open onClose={() => {}} pro={null} onUpgraded={onUpgraded} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /pay ₹199/i }));
    expect(await screen.findByText(/payment confirmed/i)).toBeInTheDocument();
    expect(onUpgraded).toHaveBeenCalledWith(expect.objectContaining({ active: true }));
    expect(api.called('POST', '/api/billing/verify')[0].body).toEqual({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
  });

  it('shows the error when verification fails, and grants nothing', async () => {
    fakeRazorpay('pay');
    mockApi({
      'GET /api/billing/plans': () => plans,
      'POST /api/billing/orders': () => order,
      'POST /api/billing/verify': () => [409, { error: 'payment_failed', detail: 'The payment was not completed.' }],
    });
    const onUpgraded = vi.fn();
    render(<UpgradeDialog open onClose={() => {}} pro={null} onUpgraded={onUpgraded} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /pay ₹199/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The payment was not completed.');
    expect(onUpgraded).not.toHaveBeenCalled();
  });

  it('closing checkout is not an error; a declined card is reported to the server', async () => {
    fakeRazorpay('fail');
    const api = mockApi({
      'GET /api/billing/plans': () => plans,
      'POST /api/billing/orders': () => order,
      'POST /api/billing/failed': () => ({ ok: true }),
    });
    render(<UpgradeDialog open onClose={() => {}} pro={null} onUpgraded={() => {}} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /pay ₹199/i }));
    await waitFor(() => expect(api.called('POST', '/api/billing/failed')).toHaveLength(1));
    expect(api.called('POST', '/api/billing/failed')[0].body).toEqual({ orderId: 'order_1', reason: 'Card declined' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so when payments are not set up', async () => {
    mockApi({ 'GET /api/billing/plans': () => ({ ...plans, enabled: false }) });
    render(<UpgradeDialog open onClose={() => {}} pro={null} onUpgraded={() => {}} />);
    expect(await screen.findByText(/payments are not available yet/i)).toBeInTheDocument();
  });
});
