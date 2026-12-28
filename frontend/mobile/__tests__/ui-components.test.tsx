import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ActionButton, FeedbackBanner, StatusBadge } from '@/components/ui';

describe('Clinical UI primitives', () => {
  it('renders StatusBadge with status label', async () => {
    const { getByText } = await render(<StatusBadge value="PENDIENTE_EXPEDIENTE" />);
    expect(getByText('PENDIENTE_EXPEDIENTE')).toBeTruthy();
  });

  it('renders FeedbackBanner with title, message and traceId', async () => {
    const { getByText } = await render(
      <FeedbackBanner
        kind="error"
        title="Bloqueo SoD (403)"
        message="No puedes aprobar tu propia solicitud."
        traceId="trace-abc-123"
      />,
    );

    expect(getByText('Bloqueo SoD (403)')).toBeTruthy();
    expect(getByText('No puedes aprobar tu propia solicitud.')).toBeTruthy();
    expect(getByText('traceId: trace-abc-123')).toBeTruthy();
  });

  it('invokes onPress on ActionButton when enabled and ignores press when disabled', async () => {
    const onPress = jest.fn();
    const { getByRole, rerender } = await render(
      <ActionButton label="Confirmar retiro" onPress={onPress} />,
    );

    await fireEvent.press(getByRole('button', { name: 'Confirmar retiro' }));
    expect(onPress).toHaveBeenCalledTimes(1);

    await rerender(<ActionButton label="Confirmar retiro" onPress={onPress} disabled />);
    await fireEvent.press(getByRole('button', { name: 'Confirmar retiro' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
