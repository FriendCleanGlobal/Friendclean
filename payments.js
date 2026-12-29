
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

window.startPayment = async function(plan) {
  const message = document.getElementById("paymentMessage");

  if (!message) {
    alert("FriendClean payment section could not be found.");
    return;
  }

  const selectedPlan = PLANS[plan];

  if (!selectedPlan) {
    message.textContent = "Invalid subscription plan.";
    return;
  }

  const email = prompt(
    "Enter your email address for your FriendClean subscription:"
  );

  if (!email) {
    message.textContent = "Payment cancelled.";
    return;
  }

  const cleanEmail = email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    message.textContent = "Please enter a valid email address.";
    return;
  }

  const buttons = document.querySelectorAll("#premium button");

  buttons.forEach(button => button.disabled = true);

  message.textContent = "Connecting securely to Paystack...";

  try {
    const response = await fetch(API_URL + "/initialize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email: cleanEmail,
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
        "Payment initialization failed."
      );
    }

    if (!result.authorization_url) {
      throw new Error("Paystack did not provide a checkout URL.");
    }

    message.textContent = "Redirecting to secure Paystack checkout...";

    window.location.assign(result.authorization_url);

  } catch (error) {
    console.error("FriendClean checkout error:", error);

    message.textContent = "Checkout error: " + error.message;

    buttons.forEach(button => button.disabled = false);
  }
};
