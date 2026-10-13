document.querySelector("form").addEventListener("submit", function(event) {
    if (!this.checkValidity()) {
        event.preventDefault();
        alert("Please fill in all required fields correctly.");
    }
});