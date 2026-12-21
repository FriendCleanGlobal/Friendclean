
const APP_ORIGIN = "https://friendcleanglobal.github.io";
const APP_CALLBACK = APP_ORIGIN + "/Friendclean/";

const PLANS = {
  monthly: 599,
  annual: 3999
};

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers
  });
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

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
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
        message: "FriendClean payment service is running"
      }, 200, headers);
    }

    if (request.method === "OPTIONS") {
      if (origin !== APP_ORIGIN) {
        return json({ error: "Origin not allowed" }, 403, headers);
      }

      return new Response(null, {
        status: 204,
        headers
      });
    }

    if (origin !== APP_ORIGIN) {
      return json({ error: "Origin not allowed" }, 403, headers);
    }

    if (!env.PAYSTACK_SECRET_KEY || !env.FRIENDCLEAN) {
      return json({
        error: "Payment or storage configuration missing"
      }, 500, headers);
    }

    if (path === "/initialize" && request.method === "POST") {
      try {
        let body;

        try {
          body = await request.json();
        } catch {
          return json({ error: "Invalid request data" }, 400, headers);
        }

        const plan = body.plan;
        const email = normalizeEmail(body.email);
        const amount = PLANS[plan];

        if (
          !amount ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
          return json({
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
              currency: "USD",
              callback_url: APP_CALLBACK,
              metadata: {
                app: "FriendClean",
                plan,
                customer_email: email
              }
            })
          }
        );

        const result = await payment.json();

        if (
          !payment.ok ||
          !result.status ||
          !result.data?.authorization_url ||
          !result.data?.reference
        ) {
          return json({
            error: result.message || "Payment initialization failed"
          }, 400, headers);
        }

        const reference = result.data.reference;

        // Save the original payment request.
        await env.FRIENDCLEAN.put(
          `pending:${reference}`,
          JSON.stringify({
            email,
            plan,
            amount,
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
        return json({
          error: "Unable to initialize payment"
        }, 500, headers);
      }
    }

    if (path === "/verify" && request.method === "GET") {
      try {
        const reference = url.searchParams.get("reference");

        if (
          !reference ||
          reference.length > 200
        ) {
          return json({
            success: false,
            message: "Valid reference required"
          }, 400, headers);
        }

        // Return an already-recorded payment without processing it again.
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
            already_processed: true
          }, 200, headers);
        }

        // Require a payment request previously initialized by FriendClean.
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
          transaction.currency !== "USD" ||
          transaction.amount !== pending.amount ||
          transaction.metadata?.app !== "FriendClean" ||
          transaction.metadata?.plan !== pending.plan ||
          normalizeEmail(transaction.metadata?.customer_email) !== pending.email
        ) {
          return json({
            success: false,
            message: "Payment details do not match"
          }, 400, headers);
        }

        // Calculate subscription expiry.
        const now = new Date();

        const oldSubscriptionText = await env.FRIENDCLEAN.get(
          `subscription:${pending.email}`
        );

        let startDate = now;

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
        }

        const expires = addMonths(
          startDate,
          pending.plan === "annual" ? 12 : 1
        );

        const subscription = {
          email: pending.email,
          plan: pending.plan,
          status: "active",
          reference,
          started_at: now.toISOString(),
          expires_at: expires.toISOString(),
          currency: "USD",
          amount: pending.amount
        };

        // Save the customer's subscription.
        await env.FRIENDCLEAN.put(
          `subscription:${pending.email}`,
          JSON.stringify(subscription)
        );

        // Save this payment reference to prevent reuse.
        await env.FRIENDCLEAN.put(
          `payment:${reference}`,
          JSON.stringify(subscription)
        );

        await env.FRIENDCLEAN.delete(
          `pending:${reference}`
        );

        return json({
          success: true,
          plan: pending.plan,
          email: pending.email,
          reference,
          expires_at: expires.toISOString()
        }, 200, headers);

      } catch (error) {
        return json({
          success: false,
          message: "Unable to verify payment"
        }, 500, headers);
      }
    }

    return json({
      error: "Endpoint not found",
      path
    }, 404, headers);
  }
};
