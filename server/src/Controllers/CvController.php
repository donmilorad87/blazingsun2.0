<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Account\Profile;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Content\ContentEditor;
use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Content\ValidationException;
use BlazingSun\Api\Controllers\Admin\ContentController;
use BlazingSun\Api\Cv\CvData;
use BlazingSun\Api\Cv\CvImages;
use BlazingSun\Api\Cv\CvPdf;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Models\ContentRepository;
use BlazingSun\Api\Models\Profiles;
use BlazingSun\Api\Page\Picture;
use Closure;

/**
 * API of an account's CV: what it says about itself in the settings (profile), the CV editor (/settings/cv/, the
 * same sections and validation as the home page's admin portal, but only ever this account's own content) and the
 * CV as a PDF. Like the rest of the account API, the SameSite=Strict session cookie is the CSRF protection.
 *
 * @phpstan-import-type User from UserStore
 */
final readonly class CvController
{
    /**
     * @param ContentRepository $content the home page's repository; an account's is made from it (forOwner)
     * @param Closure(): void $onChange clears the rendered pages
     * @param string $avatars the folder of the profile pictures
     * @param string $cache a writable folder for the PDF library
     * @param CvImages $images the pictures of a CV's own page design
     * @param Closure(string): bool $isUploadedFile is_uploaded_file(), replaceable in tests
     */
    public function __construct(
        private Accounts $accounts,
        private UserStore $users,
        private Profiles $profiles,
        private ContentRepository $content,
        private Closure $onChange,
        private string $avatars,
        private string $cache,
        private CvImages $images,
        private Closure $isUploadedFile,
    ) {
    }

    /** GET /api/account/profile — the profile and what it can choose from. */
    public function profile(Request $request): JsonResponse
    {
        return $this->profileOf($this->accounts->require());
    }

    /** POST /api/account/profile {the whole profile} */
    public function saveProfile(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $before = $this->profiles->of($user['id'])['cv_page'];
        $profile = Profile::validate($request->json());
        $this->profiles->save($user['id'], $profile);
        // A logo or background that was replaced or removed is no longer used by anything.
        foreach (['logo', 'image'] as $picture) {
            if ($before[$picture] !== '' && $before[$picture] !== $profile['cv_page'][$picture]) {
                $this->images->delete($before[$picture]);
            }
        }
        ($this->onChange)();

        return $this->profileOf($user);
    }

    /**
     * POST /api/account/cv/image (multipart: file) — a picture for the CV's own design (header logo or background).
     * It is used once the profile is saved with its name.
     * shortcut: a picture uploaded but never saved stays on disk; sweep unreferenced files if that ever adds up.
     */
    public function image(Request $request): JsonResponse
    {
        $this->accounts->require();
        $file = $request->files['file'] ?? null;
        if (!is_array($file) || !is_string($file['tmp_name'] ?? null) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new HttpException(422, 'Choose a picture of at most 4 MB');
        }
        if (!($this->isUploadedFile)($file['tmp_name'])) {
            throw new HttpException(400, 'Invalid upload');
        }
        $name = $this->images->store($file['tmp_name']);

        return new JsonResponse(201, ['name' => $name, 'url' => CvImages::url($name)]);
    }

    /** GET /api/account/cv — everything the CV editor shows: the sections' definitions and this account's values. */
    public function show(Request $request): JsonResponse
    {
        return $this->cvOf($this->accounts->require());
    }

    /** POST /api/account/cv/section {section, values, groups} */
    public function saveSection(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $body = $request->json();
        $section = $body['section'] ?? null;
        (new ContentEditor($this->content->forOwner($user['id']), $this->onChange, Definitions::cvSections()))->saveSection(is_string($section) ? $section : '', $body);

        return $this->cvOf($user);
    }

    /** POST /api/account/cv/copy {from, to} — every text of one language the other does not have yet. */
    public function copyLanguage(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $body = $request->json();
        $repository = $this->content->forOwner($user['id']);
        $languages = $repository->snapshot();
        [$from, $to] = [$body['from'] ?? null, $body['to'] ?? null];
        if (!is_string($from) || !is_string($to) || $from === $to || $languages->language($from) === null || $languages->language($to) === null) {
            throw ValidationException::single('to', 'Choose two different languages of the site');
        }
        $copied = $repository->copyLanguage($from, $to);
        ($this->onChange)();

        return new JsonResponse(200, [...$this->cvOf($user)->payload(), 'copied' => $copied]);
    }

    /**
     * GET /api/cv/pdf?user={username}&template={template}&lang={iso2} — the CV as a PDF. Anybody may have a
     * published CV; one that is not published only its owner. With &doc=letter: the owner's cover letter instead, in its own
     * template; an owner who has not written one is sent to the editor.
     */
    public function pdf(Request $request): JsonResponse
    {
        $user = $this->users->byUsername($request->query('user'));
        $profile = $user === null ? null : $this->profiles->of($user['id']);
        if ($user === null || $profile === null || !$user['active'] || (!$profile['cv_published'] && ($this->accounts->current()['id'] ?? 0) !== $user['id'])) {
            throw new HttpException(404, 'There is no such CV');
        }
        $content = $this->content->forOwner($user['id'])->snapshot();
        $lang = $content->language($request->query('lang')) === null ? $content->mainLanguage() : $request->query('lang');
        $template = isset(Definitions::CV_TEMPLATES[$request->query('template')]) ? $request->query('template') : $profile['cv_template'];
        $photo = Avatars::url($user['avatar']) === null ? null : $this->avatars . '/' . $user['avatar'];
        $cv = CvData::build($user, $profile, $content, $lang);
        $name = 'cv';
        if ($request->query('doc') === 'letter') {
            // The cover letter is written to one employer: only its owner gets it, published CV or not.
            $letter = CvData::letter($content, $lang);
            if (($this->accounts->current()['id'] ?? 0) !== $user['id']) {
                throw new HttpException(404, 'There is no such cover letter');
            }
            if ($letter['paragraphs'] === []) {
                // Nothing to download yet: its owner lands in the editor, on the cover letter, which says what to do.
                return new JsonResponse(302, [], ['Location' => '/settings/cv/#letter']);
            }
            $template = isset(Definitions::CV_TEMPLATES[$request->query('template')]) ? $template : $profile['letter_template'];
            $cv = [...$cv, 'sections' => [], 'headline' => '', 'summary' => '', 'letter' => $letter];
            $name = 'cover-letter';
        }
        // The images of the portfolio and the projects' logos as files: "/uploads/media/…" lives in the folder the profile pictures' folder is in.
        foreach ($cv['sections'] as $index => $section) {
            foreach (in_array($section['slug'], ['portfolio', 'projects'], true) ? $section['items'] : [] as $key => $item) {
                $file = (string) $item['image_file'];
                $cv['sections'][$index]['items'][$key]['image_file'] = str_starts_with($file, '/uploads/') ? dirname($this->avatars) . substr($file, 8) : '';
            }
        }
        try {
            $pdf = CvPdf::render($cv, $template, $photo, $this->cache);
        } catch (\LengthException $error) {
            throw new HttpException(422, $error->getMessage() . '. Shorten it and try again.');
        }

        return JsonResponse::file($pdf, 'application/pdf', $name . '-' . preg_replace('/[^A-Za-z0-9_-]/', '', $user['username']) . '.pdf');
    }

    /** @param User $user */
    private function profileOf(array $user): JsonResponse
    {
        return new JsonResponse(200, [
            'username' => $user['username'],
            'profile' => $this->profiles->of($user['id']),
            'networks' => Profile::NETWORKS,
            'templates' => Definitions::CV_TEMPLATES,
        ]);
    }

    /** @param User $user */
    private function cvOf(array $user): JsonResponse
    {
        $content = $this->content->forOwner($user['id'])->snapshot();
        $definitions = Definitions::cvSections();

        return new JsonResponse(200, [
            'username' => $user['username'],
            'definitions' => $definitions,
            'languages' => array_map(static fn (array $language): array => ['iso2' => $language['iso2'], 'name' => $language['name']], $content->languages),
            'main' => $content->mainLanguage(),
            'sections' => ContentController::sections($content, $definitions),
            'profile' => $this->profiles->of($user['id']),
            'templates' => Definitions::CV_TEMPLATES,
            'page_choices' => Profile::PAGE_CHOICES,
            // The images this CV uses (its portfolio), for the form's previews.
            'media' => (object) array_column(array_map(
                static fn (array $media): array => ['id' => $media['id'], 'kind' => $media['kind'], 'url' => Picture::previewUrl($media), 'width' => $media['width'], 'height' => $media['height']],
                array_values(array_filter(array_map(static fn (int $id): ?array => $content->image(Content::itemScope($id), 'image'), $content->itemIds('portfolio', 'items')))),
            ), null, 'id'),
        ]);
    }
}
