
const PAYMENT_API = "https://friendclean-payments.jacobpaul6922.workers.dev";

async function startPayment(plan, currency = "USD") {
  const email = prompt("Enter your email address:");

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    alert("Please enter a valid email address.");
    return;
  }

  try {
    const response = await fetch(`${PAYMENT_API}/initialize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        plan,
        email: email.trim()
      })
    });

    const responseText = await response.text();

    let data;

    try {
      data = JSON.parse(responseText);
    } catch {
      throw new Error(
        `Server returned an invalid response (HTTP ${response.status}).`
      );
    }

    if (!response.ok || !data.authorization_url) {
      throw new Error(
        data.error || data.message || "Payment could not be started."
      );
    }

    window.location.href = data.authorization_url;

  } catch (error) {
    alert("Payment error: " + error.message);
  }
}
