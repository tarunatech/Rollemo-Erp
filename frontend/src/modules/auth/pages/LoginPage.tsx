import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Input } from '@/components/ui';
import { useLoginMutation } from '@/modules/auth/hooks/useAuth';
import { sanitizeRedirectPath } from '@/modules/auth/utils/permissions';
import { NormalizedApiError } from '@/services/api/interceptors';

const loginFormSchema = z.object({
  email: z.string().trim().email('Enter a valid work email address').max(255),
  password: z.string().min(1, 'Password is required').max(128),
});

type LoginFormValues = z.infer<typeof loginFormSchema>;

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const loginMutation = useLoginMutation();
  const [serverError, setServerError] = useState<string | null>(null);

  const fromPath = sanitizeRedirectPath((location.state as { from?: unknown } | null)?.from);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      await loginMutation.mutateAsync({
        email: values.email.trim(),
        password: values.password,
      });
      navigate(fromPath, { replace: true });
    } catch (error) {
      if (error instanceof NormalizedApiError) {
        if (error.statusCode === 429 || error.code === 'RATE_LIMITED') {
          setServerError('Too many sign-in attempts. Please wait a few minutes and try again.');
          return;
        }
        if (error.statusCode === 401) {
          setServerError('Invalid email or password');
          return;
        }
        setServerError(error.message || 'Unable to sign in. Please try again.');
        return;
      }
      setServerError('Unable to reach the Rollamo ERP server. Please try again.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-center space-y-2 text-center">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 32 32" className="h-9 w-9 shrink-0" aria-hidden="true">
            <polygon points="16,2 28,9 28,23 16,30 4,23 4,9" fill="#F5B800" />
            <polygon points="16,2 28,9 16,16 4,9" fill="#FFD24C" />
            <polygon points="16,16 28,9 28,23 16,30" fill="#D9A300" />
          </svg>
          <div className="text-left leading-tight">
            <div className="text-base font-extrabold tracking-wide text-[#1E1F22]">ROLLAMO</div>
            <div className="text-[11px] font-bold tracking-widest text-[#8A6600]">
              ENGINEERING ERP
            </div>
          </div>
        </div>
        <h1 className="pt-2 text-lg font-bold text-[#1E1F22]">Sign in to your account</h1>
        <p className="text-xs text-[#5C5F66]">
          Internal Manufacturing Operations Portal — Rollamo Die &amp; Tool Pvt. Ltd.
        </p>
      </div>

      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{serverError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="relative">
          <Input
            label="Work Email *"
            type="email"
            autoComplete="email"
            placeholder="operator@rollamo.com"
            error={errors.email?.message}
            {...register('email')}
          />
          <Mail className="pointer-events-none absolute right-3 top-7.5 h-4 w-4 text-[#8E929B]" />
        </div>

        <div className="relative">
          <Input
            label="Password *"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            error={errors.password?.message}
            {...register('password')}
          />
          <Lock className="pointer-events-none absolute right-3 top-7.5 h-4 w-4 text-[#8E929B]" />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={loginMutation.isPending}
          className="w-full"
        >
          {loginMutation.isPending ? 'Signing in...' : 'Sign In'}
        </Button>
      </form>

      <p className="border-t border-[#E5E2DA] pt-4 text-center text-[11px] text-[#5C5F66]">
        Authorized personnel only. Contact your ERP Administrator if your account is locked or
        requires access changes.
      </p>
    </div>
  );
}
