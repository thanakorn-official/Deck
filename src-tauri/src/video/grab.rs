//! Takes pictures of one window, also of one that lies under others, and has the graphics card cut and scale them.

use super::crop::Area;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;
use windows::Foundation::{TimeSpan, TypedEventHandler};
use windows::Graphics::Capture::{
    Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession,
};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::{E_FAIL, HMODULE, HWND};
use windows::Win32::Graphics::Direct3D::Fxc::D3DCompile;
use windows::Win32::Graphics::Direct3D::{
    D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP, D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST, ID3DBlob,
};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::core::{Error, Interface, PCSTR, Result, factory, s};

/// Draws the part `part` of a picture over all of another. The smaller copies of the picture keep what is drawn
/// small from flickering; half a step towards the larger one keeps it sharp.
const SHADERS: &str = "
Texture2D picture; SamplerState smooth; cbuffer Part { float4 part; };
struct Point { float4 at : SV_Position; float2 of : TEXCOORD; };
Point corner(uint index : SV_VertexID) {
    Point p; float2 to = float2((index << 1) & 2, index & 2);
    p.at = float4(to * float2(2, -2) + float2(-1, 1), 0, 1); p.of = part.xy + to * part.zw; return p;
}
float4 colour(Point p) : SV_Target { return float4(picture.SampleBias(smooth, p.of, -0.5).rgb, 1); }";

pub type Size = (u32, u32);

/// Draws on the graphics card. Used by one thread only.
pub struct Painter {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    vertex: ID3D11VertexShader,
    pixel: ID3D11PixelShader,
    part: ID3D11Buffer,
    /// What was drawn into before, by its size, and the copy of it that can be read.
    targets: Vec<(
        Size,
        ID3D11Texture2D,
        ID3D11RenderTargetView,
        ID3D11Texture2D,
    )>,
}

/// So many sizes are in use at a time: the cells, the picture itself, and the place around it.
const TARGETS: usize = 4;

fn made<T>(made: Option<T>) -> Result<T> {
    made.ok_or_else(|| E_FAIL.into())
}

fn compile(name: PCSTR, model: PCSTR) -> Result<ID3DBlob> {
    let mut code = None;
    // SAFETY: the source lives until the call returns.
    unsafe {
        D3DCompile(
            SHADERS.as_ptr().cast(),
            SHADERS.len(),
            None,
            None,
            None,
            name,
            model,
            0,
            0,
            &mut code,
            None,
        )?;
    }
    made(code)
}

fn bytes(blob: &ID3DBlob) -> &[u8] {
    // SAFETY: the blob owns them for as long as it is borrowed.
    unsafe { std::slice::from_raw_parts(blob.GetBufferPointer().cast(), blob.GetBufferSize()) }
}

fn texture(size: Size) -> D3D11_TEXTURE2D_DESC {
    D3D11_TEXTURE2D_DESC {
        Width: size.0,
        Height: size.1,
        MipLevels: 1,
        ArraySize: 1,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC {
            Count: 1,
            Quality: 0,
        },
        ..Default::default()
    }
}

impl Painter {
    pub fn new() -> Result<Self> {
        Self::on(D3D_DRIVER_TYPE_HARDWARE).or_else(|_| Self::on(D3D_DRIVER_TYPE_WARP))
    }

    fn on(kind: windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE) -> Result<Self> {
        let (mut device, mut context) = (None, None);
        // SAFETY: plain Direct3D calls; what they are given lives until they return.
        unsafe {
            D3D11CreateDevice(
                None,
                kind,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )?;
            let (device, context) = (made(device)?, made(context)?);
            // Windows puts new pictures into the pool from threads of its own.
            let _ = (device.cast::<ID3D11Multithread>()?).SetMultithreadProtected(true);
            let (mut vertex, mut pixel, mut part, mut sampler) = (None, None, None, None);
            let code = compile(s!("corner"), s!("vs_4_0"))?;
            device.CreateVertexShader(bytes(&code), None, Some(&mut vertex))?;
            let code = compile(s!("colour"), s!("ps_4_0"))?;
            device.CreatePixelShader(bytes(&code), None, Some(&mut pixel))?;
            let buffer = D3D11_BUFFER_DESC {
                ByteWidth: 16,
                Usage: D3D11_USAGE_DEFAULT,
                BindFlags: D3D11_BIND_CONSTANT_BUFFER.0 as u32,
                ..Default::default()
            };
            device.CreateBuffer(&buffer, None, Some(&mut part))?;
            let smooth = D3D11_SAMPLER_DESC {
                Filter: D3D11_FILTER_MIN_MAG_MIP_LINEAR,
                AddressU: D3D11_TEXTURE_ADDRESS_CLAMP,
                AddressV: D3D11_TEXTURE_ADDRESS_CLAMP,
                AddressW: D3D11_TEXTURE_ADDRESS_CLAMP,
                MaxLOD: D3D11_FLOAT32_MAX,
                ..Default::default()
            };
            device.CreateSamplerState(&smooth, Some(&mut sampler))?;
            context.PSSetSamplers(0, Some(&[sampler]));
            context.IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
            Ok(Self {
                device,
                context,
                vertex: made(vertex)?,
                pixel: made(pixel)?,
                part: made(part)?,
                targets: Vec::new(),
            })
        }
    }

    fn target(
        &mut self,
        size: Size,
    ) -> Result<(ID3D11Texture2D, ID3D11RenderTargetView, ID3D11Texture2D)> {
        let at = self.targets.iter().position(|(known, ..)| *known == size);
        let target = match at {
            Some(at) => self.targets.remove(at),
            None => {
                let drawn = D3D11_TEXTURE2D_DESC {
                    BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32,
                    ..texture(size)
                };
                let read = D3D11_TEXTURE2D_DESC {
                    Usage: D3D11_USAGE_STAGING,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    ..texture(size)
                };
                let (mut to, mut view, mut copy) = (None, None, None);
                // SAFETY: as above.
                unsafe {
                    (self.device).CreateTexture2D(&drawn, None, Some(&mut to))?;
                    let to = made(to.clone())?;
                    (self.device).CreateRenderTargetView(&to, None, Some(&mut view))?;
                    (self.device).CreateTexture2D(&read, None, Some(&mut copy))?;
                }
                (size, made(to)?, made(view)?, made(copy)?)
            }
        };
        let (_, to, view, copy) = target.clone();
        // The one that was used last is the last to go.
        self.targets.insert(0, target);
        self.targets.truncate(TARGETS);
        Ok((to, view, copy))
    }

    /// The part `of` a picture, scaled to `size`: four bytes for each pixel, blue first.
    pub fn draw(&mut self, picture: &Picture, of: Area, size: Size) -> Result<Vec<u8>> {
        let size = (size.0.max(1), size.1.max(1));
        let (to, view, copy) = self.target(size)?;
        let (w, h) = (picture.size.0 as f32, picture.size.1 as f32);
        let part = [
            of.x as f32 / w,
            of.y as f32 / h,
            of.w as f32 / w,
            of.h as f32 / h,
        ];
        let viewport = D3D11_VIEWPORT {
            Width: size.0 as f32,
            Height: size.1 as f32,
            MaxDepth: 1.0,
            ..Default::default()
        };
        // SAFETY: as above; the rows are read while they are mapped, and lie as far apart as Direct3D says.
        unsafe {
            let context = &self.context;
            context.UpdateSubresource(&self.part, 0, None, part.as_ptr().cast(), 0, 0);
            context.VSSetShader(&self.vertex, None);
            context.PSSetShader(&self.pixel, None);
            context.VSSetConstantBuffers(0, Some(&[Some(self.part.clone())]));
            context.PSSetShaderResources(0, Some(&[Some(picture.view.clone())]));
            context.OMSetRenderTargets(Some(&[Some(view)]), None);
            context.RSSetViewports(Some(&[viewport]));
            context.Draw(3, 0);
            context.OMSetRenderTargets(None, None);
            context.PSSetShaderResources(0, Some(&[None]));
            context.CopyResource(&copy, &to);
            let mut map = D3D11_MAPPED_SUBRESOURCE::default();
            context.Map(&copy, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
            let row = size.0 as usize * 4;
            let mut pixels = Vec::with_capacity(row * size.1 as usize);
            for y in 0..size.1 as usize {
                let from = map.pData.cast::<u8>().add(y * map.RowPitch as usize);
                pixels.extend_from_slice(std::slice::from_raw_parts(from, row));
            }
            context.Unmap(&copy, 0);
            Ok(pixels)
        }
    }
}

/// A copy of the window on the graphics card, with smaller ones of it.
pub struct Picture {
    pub size: Size,
    texture: ID3D11Texture2D,
    view: ID3D11ShaderResourceView,
}

impl Picture {
    fn new(painter: &Painter, size: Size) -> Result<Self> {
        let desc = D3D11_TEXTURE2D_DESC {
            MipLevels: 0,
            BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
            MiscFlags: D3D11_RESOURCE_MISC_GENERATE_MIPS.0 as u32,
            ..texture(size)
        };
        let (mut texture, mut view) = (None, None);
        // SAFETY: as above.
        unsafe {
            (painter.device).CreateTexture2D(&desc, None, Some(&mut texture))?;
            let texture = made(texture)?;
            (painter.device).CreateShaderResourceView(&texture, None, Some(&mut view))?;
            Ok(Self {
                size,
                texture,
                view: made(view)?,
            })
        }
    }
}

/// Goes up when there is a new picture.
#[derive(Default)]
struct Bell {
    rung: Mutex<bool>,
    hear: Condvar,
}

/// One window being watched.
pub struct Watch {
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    token: i64,
    bell: Arc<Bell>,
    /// The size the pool was made for.
    size: SizeInt32,
    picture: Picture,
}

impl Drop for Watch {
    fn drop(&mut self) {
        // What fails here has ended already.
        let _ = self.pool.RemoveFrameArrived(self.token);
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}

/// What came of looking for a new picture.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Seen {
    New,
    Nothing,
    /// The pictures have another size than was thought, and the window has to be watched anew with this one.
    Resized(SizeInt32),
}

impl Watch {
    /// `known` is the size that the pictures of this window have. Before the first one it can only be asked for, and older
    /// versions of Windows do not always tell the truth.
    pub fn new(painter: &Painter, window: HWND, known: Option<SizeInt32>) -> Result<Self> {
        // SAFETY: a window that is gone by now is an error and nothing worse.
        let item: GraphicsCaptureItem = unsafe {
            factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?
                .CreateForWindow(window)?
        };
        let size = known.map_or_else(|| item.Size(), Ok)?;
        if size.Width <= 0 || size.Height <= 0 {
            return Err(Error::from(E_FAIL));
        }
        // SAFETY: a plain call on a live device.
        let device: IDirect3DDevice = unsafe {
            CreateDirect3D11DeviceFromDXGIDevice(&painter.device.cast::<IDXGIDevice>()?)?.cast()?
        };
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &device,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            size,
        )?;
        let bell = Arc::new(Bell::default());
        let ring = bell.clone();
        let token = pool.FrameArrived(&TypedEventHandler::new(move |_, _| {
            *crate::lock(&ring.rung) = true;
            ring.hear.notify_one();
            Ok(())
        }))?;
        let session = pool.CreateCaptureSession(&item)?;
        let _ = session.SetIsCursorCaptureEnabled(false);
        // Older versions of Windows always draw a yellow border around the window.
        let _ = session.SetIsBorderRequired(false);
        // One millisecond: the usual sixteen are rounded up to whole refreshes of the screen, and a video would stumble.
        let _ = session.SetMinUpdateInterval(TimeSpan { Duration: 10_000 });
        let picture = Picture::new(painter, (size.Width as u32, size.Height as u32))?;
        let watch = Self {
            pool,
            session,
            token,
            bell,
            size,
            picture,
        };
        watch.session.StartCapture()?;
        Ok(watch)
    }

    pub fn picture(&self) -> &Picture {
        &self.picture
    }

    /// Waits for a new picture for no longer than `patience`, and takes the newest.
    pub fn look(&self, painter: &Painter, patience: Duration) -> Result<Seen> {
        {
            let rung = crate::lock(&self.bell.rung);
            let wait = (self.bell.hear).wait_timeout_while(rung, patience, |rung| !*rung);
            let (mut rung, _) = wait.unwrap_or_else(|broken| broken.into_inner());
            if !std::mem::take(&mut *rung) {
                return Ok(Seen::Nothing);
            }
        }
        let mut newest = None;
        // It answers with an error that says it went well when there is none left.
        while let Ok(frame) = self.pool.TryGetNextFrame() {
            if let Some(old) = newest.replace(frame) {
                let _ = old.Close();
            }
        }
        let Some(frame) = newest else {
            return Ok(Seen::Nothing);
        };
        let size = frame.ContentSize()?;
        if size != self.size {
            let _ = frame.Close();
            return Ok(Seen::Resized(size));
        }
        // SAFETY: the frame, and with it the texture, lives until it is closed below.
        unsafe {
            let access: IDirect3DDxgiInterfaceAccess = frame.Surface()?.cast()?;
            let from: ID3D11Texture2D = access.GetInterface()?;
            let context = &painter.context;
            context.CopySubresourceRegion(&self.picture.texture, 0, 0, 0, 0, &from, 0, None);
            context.GenerateMips(&self.picture.view);
        }
        let _ = frame.Close();
        Ok(Seen::New)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_of_a_picture_is_cut_out_and_scaled() {
        let mut painter = Painter::new().unwrap();
        let size = (64, 32);
        let picture = Picture::new(&painter, size).unwrap();
        // Blue on the left half, red on the right.
        let pixels: Vec<u8> = (0..size.0 * size.1)
            .flat_map(|at| match at % 64 < 32 {
                true => [255, 0, 0, 255],
                false => [0, 0, 255, 255],
            })
            .collect();
        // SAFETY: as many bytes as the picture has.
        unsafe {
            let context = &painter.context;
            context.UpdateSubresource(
                &picture.texture,
                0,
                None,
                pixels.as_ptr().cast(),
                size.0 * 4,
                0,
            );
            context.GenerateMips(&picture.view);
        }
        let mut part = |x| {
            let of = Area {
                x,
                y: 4,
                w: 16,
                h: 16,
            };
            painter.draw(&picture, of, (8, 8)).unwrap()
        };
        let (left, right) = (part(8), part(40));
        assert_eq!(left.len(), 8 * 8 * 4);
        assert!(left.chunks(4).all(|pixel| pixel == [255, 0, 0, 255]));
        assert!(right.chunks(4).all(|pixel| pixel == [0, 0, 255, 255]));
    }
}
