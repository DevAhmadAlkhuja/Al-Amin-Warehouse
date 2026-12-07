import { Component, type ReactNode } from 'react';

export class WorkspaceRecovery extends Component<{ children: ReactNode; onExit: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="panel inline-error" role="alert">
      <h1>تعذّر عرض هالقسم</h1>
      <p>فيك تعيد فتح القسم أو ترجع للنظرة العامة بدون ما تمسح بيانات المستودع.</p>
      <button type="button" className="button secondary-button" onClick={() => this.setState({ failed: false })}>أعد فتح القسم</button>
      <button type="button" className="button secondary-button" onClick={this.props.onExit}>العودة إلى النظرة العامة</button>
    </section>;
  }
}
