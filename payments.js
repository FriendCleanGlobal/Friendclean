
const API_URL = "https://friendclean-payments.jacobpaul6922.workers.dev";

const PLANS = {
  monthly: {
    name: "FriendClean Premium Monthly",
    amount: 79900,
    currency: "KES"
  },
  annual: {
    name: "FriendClean Premium Annual",
    amount: 529900,
    currency: "KES"
  }
};

async function startPayment(plan) {
  const paymentMessage = document.getElementById("paymentMessage");

  if (!PLANS[plan]) {
    paymentMessage.textContent = "Invalid subscription plan.";
    return;
  }

  const selectedPlan = PLANS[plan];

  let email = prompt("Enter your email address for your FriendClean subscription:");

  if (!email) {
    paymentMessage.textContent = "Payment cancelled. Email is required.";
    return;
  }

  email = email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    paymentMessage.textContent = "Please enter a valid email address.";
    return;
  }

  const buttons = document.querySelectorAll("#premium button");

  buttons.forEach(button => {
    button.disabled = true;
  });

  paymentMessage.textContent = "Connecting securely to Paystack...";

  try {
    const response = await fetch(API_URL + "/initialize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email: email,
        plan: plan,
        amount: selectedPlan.amount,
        currency: "KES"
      })
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(
        result.error ||
        result.message ||
        "Paystack could not initialize your payment."
      );
    }

    if (!result.authorization_url) {
      throw new Error("Paystack did not return a checkout link.");
    }

    paymentMessage.textContent =
      "Payment session created. Redirecting to secure checkout...";

    window.location.href = result.authorization_url;

  } catch (error) {
    console.error("FriendClean payment error:", error);

    paymentMessage.textContent =
      "Payment could not start: " + error.message;

    buttons.forEach(button => {
      button.disabled = false;
    });
  }
}
