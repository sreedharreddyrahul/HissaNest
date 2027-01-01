import { Component, Suspense, type ReactNode } from "react";

// Failed dynamic imports are cached for this page. Only reload on request,
// so a network outage cannot cause a reload loop or replay a pending write.
export class LazySection extends Component<{
  children: ReactNode;
  fallback: ReactNode;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <div role="alert" className="p-5 text-center">
          <p>Couldn’t load this section. Check your connection and reload.</p>
          <button
            type="button"
            className="text-brand p-3 font-semibold"
            onClick={() => location.reload()}
          >
            Reload HissaNest
          </button>
        </div>
      );
    return (
      <Suspense fallback={this.props.fallback}>{this.props.children}</Suspense>
    );
  }
}
