
const APP_ORIGIN = "https://friendcleanglobal.github.io";
const APP_CALLBACK = APP_ORIGIN + "/Friendclean/";

const PLANS = {
  monthly: 79900,
  annual: 529900
};

const CURRENCY = "KES";

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function addMonths(date, months) {
  const result = new Date(date);
  const day = result.getUTCDate();

  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);

  const lastDay = new Date(
    Date.UTC(
      result.getUTCFullYear(),
      result.getUTCMonth() + 1,
      0
    )
  ).getUTCDate();

  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

function createToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hashToken(token) {
  const data = new TextEncoder().encode(token);
  const hash = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(hash))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const origin = request.headers.get("Origin") || "";

    const headers = {
      "Access-Control-Allow-Origin": APP_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Vary": "Origin"
    };

    if (path === "/" && request.method === "GET") {
      return json({
        success: true,
        message: "FriendClean payment service is running",
        currency: CURRENCY
      }, 200, headers);
    }

    if (request.method === "OPTIONS") {
      if (origin !== APP_ORIGIN) {
        return json({
          error: "Origin not allowed"
        }, 403, headers);
      }

      return new Response(null, {
        status: 204,
        headers
      });
    }

    if (origin !== APP_ORIGIN) {
      return json({
        error: "Origin not allowed"
      }, 403, headers);
    }

    if (!env.FRIENDCLEAN) {
      return json({
        error: "FriendClean storage configuration missing"
      }, 500, headers);
    }

    // CHECK PREMIUM MEMBERSHIP
    if (path === "/status" && request.method === "GET") {
      try {
        const token = url.searchParams.get("token");

        if (!token || !/^[a-f0-9]{64}$/.test(token)) {
          return json({
            success: true,
            active: false,
            message: "Membership token required"
          }, 200, headers);
        }

        const tokenHash = await hashToken(token);

        const sessionText = await env.FRIENDCLEAN.get(
          `session:${tokenHash}`
        );

        if (!sessionText) {
          return json({
            success: true,
            active: false,
            message: "Membership not found"
          }, 200, headers);
        }

        const session = JSON.parse(sessionText);

        const subscriptionText = await env.FRIENDCLEAN.get(
          `subscription:${session.email}`
        );

        if (!subscriptionText) {
          return json({
            success: true,
            active: false,
            message: "No membership found"
          }, 200, headers);
        }

        const subscription = JSON.parse(subscriptionText);
        const expiry = new Date(subscription.expires_at);

        const active =
          subscription.status === "active" &&
          subscription.session_token_hash === tokenHash &&
          !Number.isNaN(expiry.getTime()) &&
          expiry > new Date();

        return json({
          success: true,
          active,
          plan: active ? subscription.plan : null,
          expires_at: subscription.expires_at,
          message: active
            ? "Premium membership active"
            : "Membership inactive or expired"
        }, 200, headers);

      } catch (error) {
        console.error("Membership status error:", error);

        return json({
          success: false,
          active: false,
          message: "Unable to check membership"
        }, 500, headers);
      }
    }

    // INITIALIZE PAYMENT
    if (path === "/initialize" && request.method === "POST") {
      if (!env.PAYSTACK_SECRET_KEY) {
        return json({
          success: false,
          error: "Payment configuration missing"
        }, 500, headers);
      }

      try {
        let body;

        try {
          body = await request.json();
        } catch {
          return json({
            success: false,
            error: "Invalid request data"
          }, 400, headers);
        }

        const plan = body.plan;
        const email = normalizeEmail(body.email);
        const amount = PLANS[plan];

        if (
          !amount ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
          return json({
            success: false,
            error: "Invalid plan or email"
          }, 400, headers);
        }

        const payment = await fetch(
          "https://api.paystack.co/transaction/initialize",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              email,
              amount,
              currency: "KES",
              callback_url: APP_CALLBACK,
              metadata: {
                app: "FriendClean",
                plan,
                customer_email: email
              }
            })
          }
        );

        let result;

        try {
          result = await payment.json();
        } catch {
          result = {};
        }

        if (
          !payment.ok ||
          !result.status ||
          !result.data?.authorization_url ||
          !result.data?.reference
        ) {
          console.error("Paystack initialization failed:", {
            http_status: payment.status,
            message: result.message || "No message returned",
            currency: CURRENCY,
            amount,
            plan
          });

          return json({
            success: false,
            error: result.message ||
              "Payment initialization failed",
            paystack_status: payment.status,
            currency: CURRENCY,
            plan,
            amount
          }, 400, headers);
        }

        const reference = result.data.reference;

        await env.FRIENDCLEAN.put(
          `pending:${reference}`,
          JSON.stringify({
            email,
            plan,
            amount,
            currency: CURRENCY,
            reference,
            created_at: new Date().toISOString()
          }),
          { expirationTtl: 86400 }
        );

        return json({
          success: true,
          authorization_url: result.data.authorization_url,
          reference
        }, 200, headers);

      } catch (error) {
        console.error("Payment initialization exception:", error);

        return json({
          success: false,
          error: "Unable to initialize payment. Check Worker logs."
        }, 500, headers);
      }
    }

    // VERIFY PAYMENT AND ACTIVATE PREMIUM
    if (path === "/verify" && request.method === "GET") {
      if (!env.PAYSTACK_SECRET_KEY) {
        return json({
          success: false,
          message: "Payment configuration missing"
        }, 500, headers);
      }

      try {
        const reference = url.searchParams.get("reference");

        if (!reference || reference.length > 200) {
          return json({
            success: false,
            message: "Valid reference required"
          }, 400, headers);
        }

        const existingPayment = await env.FRIENDCLEAN.get(
          `payment:${reference}`
        );

        if (existingPayment) {
          const saved = JSON.parse(existingPayment);

          return json({
            success: true,
            plan: saved.plan,
            email: saved.email,
            expires_at: saved.expires_at,
            reference,
            membership_token: saved.membership_token || null,
            already_processed: true
          }, 200, headers);
        }

        const pendingData = await env.FRIENDCLEAN.get(
          `pending:${reference}`
        );

        if (!pendingData) {
          return json({
            success: false,
            message: "Payment request not found or expired"
          }, 400, headers);
        }

        const pending = JSON.parse(pendingData);

        const response = await fetch(
          "https://api.paystack.co/transaction/verify/" +
          encodeURIComponent(reference),
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`
            }
          }
        );

        const result = await response.json();
        const transaction = result.data;

        if (
          !response.ok ||
          !result.status ||
          transaction?.status !== "success"
        ) {
          return json({
            success: false,
            message: "Payment not verified"
          }, 400, headers);
        }

        const paidEmail = normalizeEmail(
          transaction.customer?.email
        );

        if (
          transaction.reference !== reference ||
          paidEmail !== pending.email ||
          transaction.currency !== CURRENCY ||
          transaction.amount !== pending.amount ||
          pending.currency !== CURRENCY ||
          transaction.metadata?.app !== "FriendClean" ||
          transaction.metadata?.plan !== pending.plan ||
          normalizeEmail(
            transaction.metadata?.customer_email
          ) !== pending.email
        ) {
          return json({
            success: false,
            message: "Payment details do not match"
          }, 400, headers);
        }

        const now = new Date();

        const oldSubscriptionText = await env.FRIENDCLEAN.get(
          `subscription:${pending.email}`
        );

        let startDate = now;
        let oldTokenHash = null;

        if (oldSubscriptionText) {
          const oldSubscription = JSON.parse(oldSubscriptionText);
          const oldExpiry = new Date(oldSubscription.expires_at);

          if (
            oldSubscription.status === "active" &&
            !Number.isNaN(oldExpiry.getTime()) &&
            oldExpiry > startDate
          ) {
            startDate = oldExpiry;
          }

          oldTokenHash =
            oldSubscription.session_token_hash || null;
        }

        const expires = addMonths(
          startDate,
          pending.plan === "annual" ? 12 : 1
        );

        const membershipToken = createToken();
        const tokenHash = await hashToken(membershipToken);

        if (oldTokenHash) {
          await env.FRIENDCLEAN.delete(
            `session:${oldTokenHash}`
          );
        }

        const subscription = {
          email: pending.email,
          plan: pending.plan,
          status: "active",
          reference,
          started_at: now.toISOString(),
          expires_at: expires.toISOString(),
          currency: CURRENCY,
          amount: pending.amount,
          session_token_hash: tokenHash
        };

        await env.FRIENDCLEAN.put(
          `session:${tokenHash}`,
          JSON.stringify({
            email: pending.email
          })
        );

        await env.FRIENDCLEAN.put(
          `subscription:${pending.email}`,
          JSON.stringify(subscription)
        );

        await env.FRIENDCLEAN.put(
          `payment:${reference}`,
          JSON.stringify({
            ...subscription,
            membership_token: membershipToken
          })
        );

        await env.FRIENDCLEAN.delete(
          `pending:${reference}`
        );

        return json({
          success: true,
          plan: pending.plan,
          email: pending.email,
          reference,
          expires_at: expires.toISOString(),
          membership_token: membershipToken
        }, 200, headers);

      } catch (error) {
        console.error("Payment verification error:", error);

        return json({
          success: false,
          message: "Unable to verify payment"
        }, 500, headers);
      }
    }

    return json({
      success: false,
      error: "Endpoint not found",
      path
    }, 404, headers);
  }
};
