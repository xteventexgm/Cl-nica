import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SIG Clínica Santa Lucía — Consola de Pruebas',
  description:
    'Consola operativa de pruebas para el Backend SIG: Retiros FEFO, Facturación con compensación, Workflow SoD, IoT/SSE, 10 KPIs y Asistente IA con RBAC.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
