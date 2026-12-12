import { Component } from "react";

/**
 * Catches unexpected React render errors so the app displays an error card instead of a blank page.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="login-page">
          <div className="login-card">
            <h2>Something went wrong</h2>
            <p className="login-error" role="alert">
              {this.state.error.message || "An unexpected UI error occurred."}
            </p>
            <button
              type="button"
              className="login-btn"
              onClick={() => window.location.reload()}
            >
              Reload CampusFix
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
