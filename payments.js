
const PAYMENT_API = "https://friendclean-payments.jacobpaul6922.workers.dev";

async function startPayment(plan) {
  const plans = {
    monthly: 79900,
    annual: 529900
  };

  if (!Object.prototype.hasOwnProperty.call(plans, plan)) {
    alert("Invalid subscription plan.");
    return;
  }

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
        plan: plan,
        email: email.trim()
      })
    });

    const data = await response.json();

    if (!response.ok || !data.success || !data.authorization_url) {
      throw new Error(data.error || "Payment initialization failed.");
    }

    window.location.assign(data.authorization_url);

  } catch (error) {
    console.error("FriendClean payment error:", error);
    alert("Payment error: " + error.message);
  }
}
