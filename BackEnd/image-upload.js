const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const uploadsRoot = path.join(__dirname, 'uploads');
const toolImagesDirectory = path.join(uploadsRoot, 'tool-images');
const MAX_IMAGE_SIZE_BYTES = 1024 * 1024;
const MIME_EXTENSIONS = new Map([
    ['image/jpeg', '.jpg'],
    ['image/png', '.png'],
    ['image/webp', '.webp']
]);

fs.mkdirSync(toolImagesDirectory, { recursive: true });

const storage = multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, toolImagesDirectory),
    filename: (_req, file, callback) => {
        callback(null, `${crypto.randomUUID()}${MIME_EXTENSIONS.get(file.mimetype)}`);
    }
});

const multerUpload = multer({
    storage,
    limits: {
        fileSize: MAX_IMAGE_SIZE_BYTES,
        files: 1
    },
    fileFilter: (_req, file, callback) => {
        if (!MIME_EXTENSIONS.has(file.mimetype)) {
            const error = new Error('Choose a JPG, JPEG, PNG, or WEBP image.');
            error.code = 'UNSUPPORTED_IMAGE_TYPE';
            callback(error);
            return;
        }
        callback(null, true);
    }
});

function uploadSingleToolImage(req, res, next) {
    multerUpload.single('image')(req, res, error => {
        if (!error) {
            next();
            return;
        }

        if (error instanceof multer.MulterError) {
            if (error.code === 'LIMIT_FILE_SIZE') {
                res.status(413).json({ message: 'Image must be 1 MB or smaller.' });
                return;
            }
            res.status(400).json({ message: 'Upload one image file using the image field.' });
            return;
        }

        if (error.code === 'UNSUPPORTED_IMAGE_TYPE') {
            res.status(415).json({ message: error.message });
            return;
        }

        next(error);
    });
}

async function removeUploadedFile(file) {
    if (!file || !file.path) return;
    try {
        await fs.promises.unlink(file.path);
    } catch (error) {
        if (error.code !== 'ENOENT') {
            console.error('Could not remove uploaded image:', error.message);
        }
    }
}

async function hasValidImageSignature(file) {
    if (!file || !MIME_EXTENSIONS.has(file.mimetype)) return false;
    const handle = await fs.promises.open(file.path, 'r');
    try {
        const header = Buffer.alloc(12);
        const { bytesRead } = await handle.read(header, 0, header.length, 0);

        if (file.mimetype === 'image/jpeg') {
            return bytesRead >= 3 &&
                header[0] === 0xff &&
                header[1] === 0xd8 &&
                header[2] === 0xff;
        }
        if (file.mimetype === 'image/png') {
            return bytesRead >= 8 &&
                header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        }
        return bytesRead >= 12 &&
            header.toString('ascii', 0, 4) === 'RIFF' &&
            header.toString('ascii', 8, 12) === 'WEBP';
    } finally {
        await handle.close();
    }
}

function publicImagePath(filename) {
    return `/uploads/tool-images/${filename}`;
}

function managedImagePath(imageUrl) {
    if (typeof imageUrl !== 'string') return null;
    const match = imageUrl.match(/^\/uploads\/tool-images\/([a-f0-9-]+\.(?:jpg|png|webp))$/i);
    return match ? path.join(toolImagesDirectory, match[1]) : null;
}

async function removeManagedImage(imageUrl) {
    const filePath = managedImagePath(imageUrl);
    if (!filePath) return;
    await removeUploadedFile({ path: filePath });
}

function isValidImageUrl(imageUrl) {
    return imageUrl == null || imageUrl === '' || (
        typeof imageUrl === 'string' &&
        imageUrl.length <= 2048 &&
        (/^https?:\/\//i.test(imageUrl) || managedImagePath(imageUrl) !== null)
    );
}

module.exports = {
    MAX_IMAGE_SIZE_BYTES,
    hasValidImageSignature,
    isValidImageUrl,
    managedImagePath,
    publicImagePath,
    removeManagedImage,
    removeUploadedFile,
    toolImagesDirectory,
    uploadSingleToolImage,
    uploadsRoot
};
