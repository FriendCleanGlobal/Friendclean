// FriendClean deployment update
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

    // Worker health check
    if (path === "/" && request.method === "GET") {
      return json({
        success: true,
        message: "FriendClean payment service is running"
      }, 200, headers);
    }

    // Safe payment-route diagnostic
    if (path === "/initialize" && request.method === "GET") {
      return json({
        success: true,
        message: "Initialize endpoint exists. Use POST to start payment."
      }, 200, headers);
    }

    // CORS preflight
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

    // Restrict payment requests
    if (origin !== APP_ORIGIN) {
      return json({
        error: "Origin not allowed"
      }, 403, headers);
    }

    if (!env.PAYSTACK_SECRET_KEY) {
      return json({
        error: "Payment configuration missing"
      }, 500, headers);
    }

    // Initialize payment
    if (path === "/initialize" && request.method === "POST") {
      try {
        let body;

        try {
          body = await request.json();
        } catch {
          return json({
            error: "Invalid request data"
          }, 400, headers);
        }

        const plan = body.plan;
        const email = String(body.email || "").trim();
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
                plan
              }
            })
          }
        );

        const result = await payment.json();

        if (
          !payment.ok ||
          !result.status ||
          !result.data?.authorization_url
        ) {
          return json({
            error: result.message || "Paystack payment initialization failed"
          }, 400, headers);
        }

        return json({
          success: true,
          authorization_url: result.data.authorization_url,
          reference: result.data.reference
        }, 200, headers);

      } catch (error) {
        return json({
          error: "Unable to initialize payment"
        }, 500, headers);
      }
    }

    // Verify payment
    if (path === "/verify" && request.method === "GET") {
      try {
        const reference = url.searchParams.get("reference");

        if (!reference) {
          return json({
            success: false,
            message: "Reference required"
          }, 400, headers);
        }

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

        if (
          !response.ok ||
          !result.status ||
          result.data?.status !== "success"
        ) {
          return json({
            success: false,
            message: "Payment not verified"
          }, 400, headers);
        }

        const paidPlan = result.data.metadata?.plan;
        const expectedAmount = PLANS[paidPlan];

        if (
          !expectedAmount ||
          result.data.currency !== "USD" ||
          result.data.amount !== expectedAmount ||
          result.data.metadata?.app !== "FriendClean"
        ) {
          return json({
            success: false,
            message: "Payment details do not match"
          }, 400, headers);
        }

        return json({
          success: true,
          plan: paidPlan,
          reference: result.data.reference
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
