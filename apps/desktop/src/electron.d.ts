
export {};

type DetectedApplication = {
    name: string;
    title?: string;
    port: number;
    pid: number;
    host: string;
    address?: string;
    process: string;
    framework: string;
    status: number;
    url: string;
};

type SharingSession = {
    url: string;
    host: string;
    port: number;
    startedAt: string;
    durationMinutes: number;
    expiresAt: string;
};

declare global {
    interface Window {
        easeDemo: {
            platform: string;
            version: string;

            startSharing: (
                host: string | null,
                port: number,
                password: string,
                durationMinutes: number
            ) => Promise<{
                success: boolean;
                url: string;
                host: string;
                port: number;
                startedAt: string;
                durationMinutes: number;
                expiresAt: string;
            }>;

            startProjectSharing: (
                projectFolder: string,
                password: string,
                durationMinutes: number
            ) => Promise<{
                success: boolean;
                url: string;
                host: string;
                port: number;
                startedAt: string;
                durationMinutes: number;
                expiresAt: string;
            }>;

            getSharingStatus: () => Promise<
                | ({ active: true } & SharingSession)
                | { active: false; session: null }
            >;

            stopSharing: () => Promise<{
                success: boolean;
            }>;

            detectApplications: () => Promise<DetectedApplication[]>;

            selectProjectFolder: () => Promise<string | null>;

            onSharingExpired: (
                callback: () => void
            ) => () => void;
        };
    }
}


declare global {
    interface Window {
        easeDemo: {
            platform: string;
            version: string;

            startSharing: (
                host: string | null,
                port: number,
                password: string,
                durationMinutes: number
            ) => Promise<{
                success: boolean;
                url: string;
                host: string;
                port: number;
                startedAt: string;
                durationMinutes: number;
                expiresAt: string;
            }>;

            getSharingStatus: () => Promise<
                | ({ active: true } & SharingSession)
                | { active: false; session: null }
            >;

            stopSharing: () => Promise<{
                success: boolean;
            }>;

            detectApplications: () => Promise<DetectedApplication[]>;

            onSharingExpired: (callback: () => void) => () => void;
        };
    }
}
