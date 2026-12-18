
const APP_ORIGIN = "https://friendcleanglobal.github.io";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = {
      "Access-Control-Allow-Origin": APP_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    const url = new URL(request.url);

    if (origin !== APP_ORIGIN) {
      return Response.json(
        { error: "Origin not allowed" },
        { status: 403, headers }
      );
    }

    if (!env.PAYSTACK_SECRET_KEY) {
      return Response.json(
        { error: "Payment configuration missing" },
        { status: 500, headers }
      );
    }

    if (url.pathname === "/initialize" && request.method === "POST") {
      try {
        const body = await request.json();
        const plans = { monthly: 599, annual: 3999 };
        const amount = plans[body.plan];

        if (!amount || !body.email || !body.email.includes("@")) {
          return Response.json(
            { error: "Invalid plan or email" },
            { status: 400, headers }
          );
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
              email: body.email,
              amount,
              currency: "USD",
              callback_url: APP_ORIGIN + "/Friendclean/",
              metadata: { app: "FriendClean", plan: body.plan }
            })
          }
        );

        const result = await payment.json();

        if (!result.status) {
          return Response.json(
            { error: result.message || "Payment failed" },
            { status: 400, headers }
          );
        }

        return Response.json({
          authorization_url: result.data.authorization_url,
          reference: result.data.reference
        }, { headers });

      } catch {
        return Response.json(
          { error: "Unable to initialize payment" },
          { status: 500, headers }
        );
      }
    }

    if (url.pathname === "/verify" && request.method === "GET") {
      const reference = url.searchParams.get("reference");

      if (!reference) {
        return Response.json(
          { error: "Reference required" },
          { status: 400, headers }
        );
      }

      const response = await fetch(
        "https://api.paystack.co/transaction/verify/" +
        encodeURIComponent(reference),
        {
          headers: {
            Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`
          }
        }
      );

      const result = await response.json();

      if (!result.status || result.data?.status !== "success") {
        return Response.json(
          { success: false, message: "Payment not verified" },
          { status: 400, headers }
        );
      }

      return Response.json({
        success: true,
        plan: result.data.metadata?.plan,
        reference: result.data.reference
      }, { headers });
    }

    return Response.json(
      { message: "FriendClean payment service is running" },
      { headers }
    );
  }
};
