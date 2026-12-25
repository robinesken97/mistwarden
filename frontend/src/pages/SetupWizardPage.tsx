// Modified for Mistwarden on 2026-12-04: the tagline drops the upstream's word.
// ============================================
// Setup Wizard Page
// First-time setup for a Mistwarden installation
// Multi-step wizard with form validation
// Modified for Mistwarden on 2026-11-24: Mistwarden name, lantern and night scene.
// Modified for Mistwarden on 2026-12-25: the sign-in card and the step track.
// ============================================

import { useState, useEffect, FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { motion, AnimatePresence } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import { CircleCheckBig, Loader2, Settings, Sparkles, UserPlus } from 'lucide-react';
import { setupService } from '@/services/setup.service';
import { useAuth } from '@/contexts/AuthContext';
import {
  isValidEmail,
  isStrongPassword,
  getPasswordStrength,
  type PasswordStrength,
} from '@/utils/validation';
import Button from '@/components/ui/Button';
import PasswordStrengthIndicator from '@/components/PasswordStrengthIndicator';
import { apiErrorMessage, apiErrorStatus, apiErrorText, errorSummary } from '@/utils/errors';
import { DISPLAY_NAME_MIN_LENGTH, DISPLAY_NAME_MAX_LENGTH } from '@/constants/accountLimits';
import AuthPage, { AUTH_BODY, AuthField, AuthLead } from '@/components/common/AuthCard';
import { RingSymbol } from '@/components/common/ChangeList';
import StepTrack from '@/components/ui/StepTrack';
import { Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import { OnOff } from '@/components/ui/SettingsBlocks';

// ============================================
// Types
// ============================================

interface AdminAccountData {
  email: string;
  password: string;
  confirmPassword: string;
  displayName: string;
}

interface SystemConfigData {
  instanceName: string;
  enableRegistration: boolean;
}

const STEPS = [
  { label: 'Welcome', icon: Sparkles, title: 'Welcome to Mistwarden' },
  { label: 'Account', icon: UserPlus, title: 'Create admin account' },
  { label: 'Settings', icon: Settings, title: 'System configuration' },
  { label: 'Review', icon: CircleCheckBig, title: 'Review and confirm' },
];

// ============================================
// Main Component
// ============================================

export default function SetupWizardPage() {
  const navigate = useNavigate();
  const { adoptSession } = useAuth();

  // Step management
  const [currentStep, setCurrentStep] = useState(1);
  const stepExit = useMotionExit({ opacity: 0, x: -20 });
  const totalSteps = 4;

  // Form data
  const [adminData, setAdminData] = useState<AdminAccountData>({
    email: '',
    password: '',
    confirmPassword: '',
    displayName: '',
  });

  const [systemConfig, setSystemConfig] = useState<SystemConfigData>({
    instanceName: 'Mistwarden',
    enableRegistration: false,
  });

  // The one-time token the backend printed in its log at start (or the
  // SETUP_TOKEN value in .env). The server refuses the wizard without it, so
  // a stranger who reaches a fresh instance first cannot become its admin.
  const [setupToken, setSetupToken] = useState('');

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Guard: the wizard is only for a brand-new install. If setup is already
  // complete (an existing install or a container update), never show the form —
  // bounce to the landing page. POST /api/setup/init also rejects
  // re-initialization server-side; this keeps the URL from exposing the wizard.
  const [checkingStatus, setCheckingStatus] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setupService.checkSetupStatus()
      .then((status) => {
        if (cancelled) return;
        if (!status.needsSetup) {
          navigate('/', { replace: true });
        } else {
          setCheckingStatus(false);
        }
      })
      // On a failed check, allow the wizard through — the backend still guards
      // against double-initialization, so this can't corrupt an existing install.
      .catch(() => { if (!cancelled) setCheckingStatus(false); });
    return () => { cancelled = true; };
  }, [navigate]);

  // Password strength
  const passwordStrength = adminData.password
    ? getPasswordStrength(adminData.password)
    : null;

  // ============================================
  // Validation
  // ============================================

  const validateStep2 = (): boolean => {
    const errors: Record<string, string> = {};

    // Setup token
    if (!setupToken.trim()) {
      errors.setupToken = 'Setup token is required.';
    }

    // Display name
    if (adminData.displayName.trim().length < DISPLAY_NAME_MIN_LENGTH) {
      errors.displayName = 'Display name is required.';
    } else if (adminData.displayName.trim().length > DISPLAY_NAME_MAX_LENGTH) {
      errors.displayName = `Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or fewer`;
    }

    // Email
    if (!adminData.email) {
      errors.email = 'Email is required.';
    } else if (!isValidEmail(adminData.email)) {
      errors.email = 'Please enter a valid email address.';
    }

    // Password
    if (!adminData.password) {
      errors.password = 'Password is required.';
    } else if (!isStrongPassword(adminData.password)) {
      errors.password =
        'Password must be at least 12 characters with uppercase, lowercase, number, and special character.';
    }

    // Confirm password
    if (!adminData.confirmPassword) {
      errors.confirmPassword = 'Please confirm your password.';
    } else if (adminData.password !== adminData.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const validateStep3 = (): boolean => {
    const errors: Record<string, string> = {};

    if (!systemConfig.instanceName) {
      errors.instanceName = 'Instance name is required.';
    } else if (systemConfig.instanceName.length < 2) {
      errors.instanceName = 'Instance name must be at least 2 characters.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // ============================================
  // Navigation
  // ============================================

  const handleNext = () => {
    setError(null);
    setFieldErrors({});

    // Validate current step
    if (currentStep === 2 && !validateStep2()) {
      return;
    }
    if (currentStep === 3 && !validateStep3()) {
      return;
    }

    if (currentStep < totalSteps) {
      setCurrentStep(currentStep + 1);
    }
  };

  const goTo = (step: number) => {
    setError(null);
    setFieldErrors({});
    setCurrentStep(step);
  };

  const handleBack = () => {
    if (currentStep > 1) goTo(currentStep - 1);
  };

  // ============================================
  // Submit
  // ============================================

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      // Call setup initialization endpoint.
      //
      // The system configuration step travels with the admin's details: it was
      // collected and shown back on the review screen but never sent, so every
      // instance came up with the defaults no matter what was chosen.
      const { user } = await setupService.initializeSetup({
        setupToken: setupToken.trim(),
        email: adminData.email,
        password: adminData.password,
        displayName: adminData.displayName,
        instanceName: systemConfig.instanceName,
        allowRegistration: systemConfig.enableRegistration,
      });

      // Take up the session the server just created. `refreshUser()` cannot do
      // this — it returns early while the context still thinks nobody is signed
      // in, which is exactly the state we are in here, so the navigation below
      // used to hit the route guard and bounce the new admin to the login page.
      adoptSession(user);

      // Redirect to dashboard
      navigate('/dashboard');
    } catch (err) {
      console.error('Setup error:', errorSummary(err));

      const serverError = apiErrorText(err);
      if (serverError) {
        setError(apiErrorMessage(err) || serverError);
      } else if (apiErrorStatus(err) === 400) {
        setError('Setup has already been completed.');
      } else {
        setError('An error occurred during setup. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  // ============================================
  // Render Steps
  // ============================================

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        return <Step1Welcome />;
      case 2:
        return (
          <Step2AdminAccount
            data={adminData}
            setData={setAdminData}
            setupToken={setupToken}
            setSetupToken={setSetupToken}
            fieldErrors={fieldErrors}
            passwordStrength={passwordStrength}
          />
        );
      case 3:
        return (
          <Step3SystemConfig
            data={systemConfig}
            setData={setSystemConfig}
            fieldErrors={fieldErrors}
          />
        );
      case 4:
        return <Step4Review adminData={adminData} systemConfig={systemConfig} />;
      default:
        return null;
    }
  };

  // ============================================
  // Main Render
  // ============================================

  // Don't flash the wizard while we confirm this is actually a fresh install.
  if (checkingStatus) {
    return (
      <div
        className="min-h-page flex items-center justify-center"
        aria-live="polite"
        aria-label="Checking setup status"
      >
        <Loader2 className="w-8 h-8 text-brand-ink animate-spin" aria-hidden="true" />
      </div>
    );
  }

  const step = STEPS[currentStep - 1];

  return (
    <AuthPage icon={step.icon} title={step.title}>
      {error && <AuthLead tone="bad" role="alert">{error}</AuthLead>}

      {/* Step Content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          className={AUTH_BODY}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={stepExit}
          transition={{ duration: 0.3 }}
        >
          {renderStep()}
        </motion.div>
      </AnimatePresence>

      <StepTrack
        labels={STEPS.map((x) => x.label)}
        current={currentStep - 1}
        onBack={(i) => goTo(i + 1)}
        disabled={loading}
        className="mt-2"
      />

      {/* Navigation Buttons */}
      <div className={cn('mt-2 grid gap-2', currentStep > 1 && 'grid-cols-2')}>
        {currentStep > 1 && (
          <Button type="button" variant="soft" onClick={handleBack} disabled={loading}>
            Back
          </Button>
        )}
        {currentStep < totalSteps ? (
          <Button type="button" variant="soft-accent" onClick={handleNext} disabled={loading}>
            Next
          </Button>
        ) : (
          <form onSubmit={handleSubmit} className="grid">
            <Button type="submit" variant="soft-accent" loading={loading}>
              {loading ? 'Setting up' : 'Complete setup'}
            </Button>
          </form>
        )}
      </div>
    </AuthPage>
  );
}

// ============================================
// Step 1: Welcome
// ============================================

function Step1Welcome() {
  return (
    <>
      <AuthLead>
        This wizard will guide you through setting up your self-hosted Virtual Tabletop for narrative-driven campaigns.
      </AuthLead>
      <RowGroup title="What we'll set up" headAs="h2">
        <Row lead={<RingSymbol><UserPlus /></RingSymbol>} title="Create your administrator account" />
        <Row lead={<RingSymbol><Settings /></RingSymbol>} title="Configure basic system settings" />
        <Row lead={<RingSymbol><CircleCheckBig /></RingSymbol>} title="Complete the installation process" />
      </RowGroup>
      <AuthLead>This process takes about 2 minutes. Click Next to begin.</AuthLead>
    </>
  );
}

// ============================================
// Step 2: Admin Account
// ============================================

interface Step2Props {
  data: AdminAccountData;
  setData: (data: AdminAccountData) => void;
  setupToken: string;
  setSetupToken: (token: string) => void;
  fieldErrors: Record<string, string>;
  passwordStrength: PasswordStrength | null;
}

function Step2AdminAccount({ data, setData, setupToken, setSetupToken, fieldErrors, passwordStrength }: Step2Props) {
  return (
    <>
      <AuthLead>This account will have full system access.</AuthLead>
      <AuthField
        id="setupToken"
        label="Setup token"
        type="text"
        value={setupToken}
        onChange={(e) => setSetupToken(e.target.value)}
        error={fieldErrors.setupToken}
        inputClassName="font-mono"
        placeholder="Paste the token from the backend log"
        autoComplete="off"
        spellCheck={false}
      >
        <div>
          <Hint>
            Proves you run this server. Find it in the backend log, in a line that starts &quot;Setup is not
            complete&quot;. Run this on the server:
          </Hint>
          <code className="my-2 block rounded-lg bg-canvas px-3 py-2 font-mono text-[13px] leading-5 wrap-anywhere text-ink">
            docker compose logs backend
          </code>
          <Hint>If you set SETUP_TOKEN in your .env file, enter that value instead.</Hint>
        </div>
      </AuthField>
      <AuthField
        id="displayName"
        label="Display name"
        type="text"
        value={data.displayName}
        onChange={(e) => setData({ ...data, displayName: e.target.value })}
        error={fieldErrors.displayName}
        placeholder="Your name"
        maxLength={DISPLAY_NAME_MAX_LENGTH}
      />
      <AuthField
        id="email"
        label="Email"
        type="email"
        value={data.email}
        onChange={(e) => setData({ ...data, email: e.target.value })}
        error={fieldErrors.email}
        placeholder="admin@example.com"
      />
      <AuthField
        id="password"
        label="Password"
        type="password"
        value={data.password}
        onChange={(e) => setData({ ...data, password: e.target.value })}
        error={fieldErrors.password}
        placeholder="At least 12 characters"
      >
        <PasswordStrengthIndicator password={data.password} strength={passwordStrength} />
      </AuthField>
      <AuthField
        id="confirmPassword"
        label="Confirm password"
        type="password"
        value={data.confirmPassword}
        onChange={(e) => setData({ ...data, confirmPassword: e.target.value })}
        error={fieldErrors.confirmPassword}
        placeholder="Re-enter your password"
      />
    </>
  );
}

// ============================================
// Step 3: System Configuration
// ============================================

interface Step3Props {
  data: SystemConfigData;
  setData: (data: SystemConfigData) => void;
  fieldErrors: Record<string, string>;
}

function Step3SystemConfig({ data, setData, fieldErrors }: Step3Props) {
  return (
    <>
      <AuthLead>Customize your Mistwarden instance.</AuthLead>
      <AuthField
        id="instanceName"
        label="Instance name"
        type="text"
        value={data.instanceName}
        onChange={(e) => setData({ ...data, instanceName: e.target.value })}
        error={fieldErrors.instanceName}
        placeholder="Mistwarden"
      >
        <Hint>Shown in the browser tab and in the emails the instance sends.</Hint>
      </AuthField>
      <Row
        flush
        className="mt-4"
        title={<span aria-hidden="true">Public registration</span>}
        line={<span id="enableRegistration-help">Allow anyone to create an account on this instance. You can change this later in system settings. Recommended: keep this off for private instances.</span>}
        trailing={<OnOff label="Public registration" checked={data.enableRegistration} onChange={(v) => setData({ ...data, enableRegistration: v })} describedBy="enableRegistration-help" />}
      />
    </>
  );
}

// ============================================
// Step 4: Review
// ============================================

interface Step4Props {
  adminData: AdminAccountData;
  systemConfig: SystemConfigData;
}

function Step4Review({ adminData, systemConfig }: Step4Props) {
  const fact = (name: string, value: string) => (
    <Row flush title={name} trailing={<span className="text-sm wrap-anywhere text-ink-muted">{value}</span>} />
  );
  return (
    <>
      <AuthLead>Please review your configuration before completing setup.</AuthLead>
      <RowGroup title="Administrator account" headAs="h2">
        {fact('Display name', adminData.displayName)}
        {fact('Email', adminData.email)}
        {fact('Password', '••••••••••••')}
        {fact('Setup token', 'Entered')}
      </RowGroup>
      <RowGroup title="Instance settings" headAs="h2">
        {fact('Instance name', systemConfig.instanceName)}
        {fact('Public registration', systemConfig.enableRegistration ? 'Enabled' : 'Disabled')}
      </RowGroup>
      <AuthLead>
        Click <b>Complete setup</b> to create your admin account and finish the installation. You will be automatically
        signed in and redirected to the dashboard.
      </AuthLead>
    </>
  );
}
