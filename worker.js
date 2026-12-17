
const SITE_ORIGIN = "https://friendcleanglobal.github.io";
const SITE_URL = "https://friendcleanglobal.github.io/Friendclean/";

const PLANS = {
  monthly: 79900,
  annual: 529900
};

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": SITE_ORIGIN,
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": SITE_ORIGIN,
          "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return response({
        service: "FriendClean Payments",
        status: "ready"
      });
    }

    if (url.pathname === "/initialize" && request.method === "POST") {
      try {
        if (!env.PAYSTACK_SECRET_KEY) {
          return response({ message: "Payment service is not configured." }, 500);
        }

        const body = await request.json();
        const plan = body.plan;
        const email = String(body.email || "").trim();

        if (!PLANS[plan]) {
          return response({ message: "Invalid plan." }, 400);
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return response({ message: "Enter a valid email address." }, 400);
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
              amount: PLANS[plan],
              currency: "KES",
              callback_url: SITE_URL,
              metadata: {
                product: "FriendClean",
                plan: plan
              }
            })
          }
        );

        const result = await payment.json();

        if (!payment.ok || !result.status) {
          return response({
            message: result.message || "Could not start payment."
          }, 400);
        }

        return response({
          authorization_url: result.data.authorization_url,
          reference: result.data.reference
        });

      } catch (error) {
        return response({ message: "Payment request failed." }, 500);
      }
    }

    return response({ message: "Route not found." }, 404);
  }
};
